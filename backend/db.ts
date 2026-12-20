import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactGetCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'
import { shipments } from '../src/shipments.ts'
import type { AuditEvent } from '../shared/contracts.ts'
import { active, Failure, now, type Meta, type RunsRepo, type State } from './runs.ts'
import type { ClaimRepo, Receipt } from './claim.ts'

const db = DynamoDBDocumentClient.from(
  new DynamoDBClient({
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 600, requestTimeout: 1600, throwOnRequestTimeout: true },
  }),
)
const TableName = process.env.TABLE_NAME!
const key = (id: string, SK: string) => ({ PK: 'RUN#' + id, SK })
const slot = 'SLOT#REEFER01'
type Action = NonNullable<TransactWriteCommandInput['TransactItems']>[number]

export function classify(err: unknown): never {
  const e = err as { name: string; CancellationReasons?: { Code?: string }[] }
  if (e.name === 'TransactionCanceledException') {
    const reasons = e.CancellationReasons?.map((r) => r.Code).filter((c) => c && c !== 'None')
    if (
      reasons?.length &&
      reasons.every((c) => c === 'TransactionConflict' || c === 'ConditionalCheckFailed')
    )
      throw new Failure('TRANSACTION_CONFLICT', 503)
    throw new Failure('SERVICE_UNAVAILABLE', 503)
  }
  if (e.name === 'TransactionConflictException') throw new Failure('TRANSACTION_CONFLICT', 503)
  if (err instanceof Failure) throw err
  throw new Failure('SERVICE_UNAVAILABLE', 503)
}
async function write(TransactItems: Action[]) {
  await db.send(new TransactWriteCommand({ TransactItems })).catch(classify)
}
function put(m: Meta, sk: string, data: unknown): Action {
  return {
    Put: {
      TableName,
      Item: { ...key(m.runId, sk), expiresAt: m.expiresAt, data },
      ConditionExpression: 'attribute_not_exists(PK)',
    },
  }
}
function log(m: Meta, e: AuditEvent) {
  return put(m, 'EVENT#' + e.timestamp + '#' + e.eventId, e)
}
function guard(m: Meta) {
  return {
    TableName,
    Key: key(m.runId, 'META'),
    ConditionExpression: 'expiresAt > :now AND #d.revision = :rev AND #d.#s = :active',
    ExpressionAttributeNames: { '#d': 'data', '#s': 'status' },
    ExpressionAttributeValues: { ':now': now(), ':rev': m.revision, ':active': 'ACTIVE' },
  }
}
export const repo: RunsRepo & ClaimRepo = {
  async seed(state, event) {
    const { shipments: lots, slot: capacity, reservations, ...m } = state
    await write([
      put(m, 'META', { ...m, status: 'ACTIVE' }),
      put(m, slot, capacity),
      ...lots.map((s) => put(m, 'SHIPMENT#' + s.id, s)),
      log(m, event),
    ])
  },
  async lookup(id, request) {
    const item = await db
      .send(new GetCommand({ TableName, Key: key(id, 'REQUEST#' + request), ConsistentRead: true }))
      .catch(classify)
    return item.Item?.data as Receipt | undefined
  },
  async read(id) {
    // One serializable snapshot of the bounded six-lot run, excluding unbounded history.
    const keys = [
      'META',
      slot,
      ...shipments.map((s) => 'SHIPMENT#' + s.id),
      ...shipments.map((s) => 'CLAIM#' + s.id),
    ]
    const result = await db
      .send(
        new TransactGetCommand({
          TransactItems: keys.map((sk) => ({ Get: { TableName, Key: key(id, sk) } })),
        }),
      )
      .catch(classify)
    const [meta, capacity, ...rows] = result.Responses!.map((r) => r.Item?.data)
    if (!meta) return undefined
    const { status, ...m } = meta
    active(m as Meta)
    if (status !== 'ACTIVE') throw new Failure('SIMULATION_EXPIRED', 410)
    const lots = rows.slice(0, shipments.length)
    if (!capacity || lots.some((x) => !x)) throw new Failure('SERVICE_UNAVAILABLE', 503)
    return {
      ...m,
      slot: capacity,
      shipments: lots,
      reservations: rows.slice(shipments.length).filter(Boolean),
    } as State
  },
  async delay(m, hours, event) {
    const g = guard(m)
    await write([
      {
        Update: {
          ...g,
          UpdateExpression: 'SET #d.delayHours = :h, #d.revision = :next',
          ExpressionAttributeValues: {
            ...g.ExpressionAttributeValues,
            ':h': hours,
            ':next': m.revision + 1,
          },
        },
      },
      log(m, event),
    ])
  },
  async commit(m, req, request, receipt, event) {
    const { result } = receipt
    const actions: Action[] = [{ ConditionCheck: guard(m) }, put(m, 'REQUEST#' + request, receipt)]
    if (event) actions.push(log(m, event))
    if (!('error' in result)) {
      const capacity = {
        TableName,
        Key: key(m.runId, slot),
        ExpressionAttributeNames: { '#d': 'data', '#r': 'remaining' },
      }
      const shipment = {
        TableName,
        Key: key(m.runId, 'SHIPMENT#' + req.shipmentId),
        ExpressionAttributeNames: { '#d': 'data' },
        ConditionExpression: '#d.allocationStatus = :open',
      }
      if (result.status === 'RESERVED') {
        actions.push(
          {
            Update: {
              ...capacity,
              ConditionExpression: '#d.#r > :zero',
              UpdateExpression: 'SET #d.#r = #d.#r - :one',
              ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
            },
          },
          {
            Update: {
              ...shipment,
              UpdateExpression: 'SET #d.allocationStatus = :reserved',
              ExpressionAttributeValues: { ':open': 'OPEN', ':reserved': 'RESERVED' },
            },
          },
          put(m, 'CLAIM#' + req.shipmentId, result),
        )
      } else {
        actions.push(
          {
            ConditionCheck: {
              ...capacity,
              ConditionExpression: '#d.#r = :zero',
              ExpressionAttributeValues: { ':zero': 0 },
            },
          },
          { ConditionCheck: { ...shipment, ExpressionAttributeValues: { ':open': 'OPEN' } } },
        )
      }
    }
    await write(actions)
  },
  async events(id, limit, cursor) {
    const page = await db
      .send(
        new QueryCommand({
          TableName,
          ConsistentRead: true,
          ScanIndexForward: false,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK,:prefix)',
          ExpressionAttributeValues: { ':pk': 'RUN#' + id, ':prefix': 'EVENT#' },
          Limit: limit,
          ExclusiveStartKey: cursor ? key(id, cursor) : undefined,
        }),
      )
      .catch(classify)
    return {
      events: (page.Items ?? []).map((i) => i.data as AuditEvent),
      nextCursor: page.LastEvaluatedKey?.SK,
    }
  },
}
