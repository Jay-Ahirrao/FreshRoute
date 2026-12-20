import { test } from 'node:test'
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda'
import { handler } from '../backend/handler.ts'
import { repo as database } from '../backend/db.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { claim, retry, type ClaimRepo, type Receipt } from '../backend/claim.ts'
import { active, create, Failure, run, type State, type RunsRepo } from '../backend/runs.ts'
import { classify } from '../backend/db.ts'
import type { AuditEvent, ClaimRequest } from '../shared/contracts.ts'

async function fixture() {
  const receipts = new Map<string, Receipt>()
  const history: AuditEvent[] = []
  let state: State
  const repo: RunsRepo & ClaimRepo = {
    async seed(s, e) {
      state = structuredClone(s)
      history.push(e)
    },
    async read(id) {
      return id === state.runId ? structuredClone(state) : undefined
    },
    async events() {
      return { events: history }
    },
    async delay(_, hours, e) {
      state.delayHours = hours
      state.revision++
      history.push(e)
    },
    async lookup(_, k) {
      return receipts.get(k)
    },
    async commit(snapshot, req, k, r, e) {
      if (
        receipts.has(k) ||
        snapshot.revision !== state.revision ||
        state.slot.remaining !== snapshot.slot.remaining
      )
        throw new Failure('TRANSACTION_CONFLICT', 503)
      if ('status' in r.result && r.result.status === 'RESERVED') {
        state.slot.remaining--
        state.shipments.find((s) => s.id === req.shipmentId)!.allocationStatus = 'RESERVED'
        state.reservations.push(r.result)
      }
      receipts.set(k, r)
      if (e) history.push(e)
    },
  }
  const { runId } = await create(repo)
  await run(repo, runId, 12)
  const req: ClaimRequest = { runId, shipmentId: 'PNQ-01', slotId: 'REEFER01', expectedRevision: 1 }
  const reserve = (id: string, key: string = randomUUID()) =>
    retry(() => claim(repo, { ...req, shipmentId: id }, key))
  return { repo, req, history, receipts, reserve, snapshot: () => state }
}

test('five concurrent intents reserve once and compute fallback from persisted delay', async () => {
  const { reserve, snapshot, history } = await fixture()
  const results = await Promise.all(
    snapshot()
      .shipments.slice(0, 5)
      .map((s) => reserve(s.id, s.id)),
  )
  assert.equal(results.filter((r) => r.status === 'RESERVED').length, 1)
  assert.equal(results.filter((r) => r.status === 'REROUTED').length, 4)
  assert.equal(snapshot().slot.remaining, 0)
  assert.equal(snapshot().reservations.length, 1)
  const loser = await reserve('PNQ-02', 'PNQ-02')
  assert.ok(loser.status === 'REROUTED' && loser.recommendedOption === 'storage')
  assert.equal(history.length, 7)
})
test('lost response, 100 replays after delay changes, payload mismatch and duplicate allocation', async () => {
  const { repo, req, reserve, snapshot } = await fixture()
  const first = await reserve('PNQ-01', 'k')
  assert.equal(first.netInr, 81897)
  await run(repo, req.runId, 0.5)
  for (let i = 0; i < 100; i++) assert.deepEqual(await reserve('PNQ-01', 'k'), first)
  await assert.rejects(reserve('PNQ-02', 'k'), { code: 'IDEMPOTENCY_KEY_REUSED' })
  await assert.rejects(claim(repo, { ...req, expectedRevision: undefined }, 'b'), {
    code: 'ALREADY_ALLOCATED',
  })
  assert.deepEqual(snapshot().reservations, [first])
})
test('expired, missing, stale, and invalid input', async () => {
  const { repo, req, reserve, snapshot } = await fixture()
  await assert.rejects(claim(repo, { ...req, runId: randomUUID() }, 'k'), {
    code: 'SIMULATION_NOT_FOUND',
  })
  await assert.rejects(reserve('PNQ-99'), { code: 'SHIPMENT_NOT_FOUND' })
  await assert.rejects(claim(repo, { ...req, expectedRevision: 2 }, 'k'), {
    code: 'STALE_SIMULATION_REVISION',
  })
  await run(repo, req.runId, 12)
  assert.equal(snapshot().revision, 1)
  for (const h of [NaN, Infinity, 49, -1])
    await assert.rejects(run(repo, req.runId, h), { code: 'INVALID_INPUT' })
  await run(repo, req.runId, 1)
  await assert.rejects(claim(repo, { ...req, expectedRevision: 2 }, 'k'), {
    code: 'STALE_SIMULATION_REVISION',
  })
  snapshot().expiresAt = 0
  assert.throws(() => active(snapshot()), { code: 'SIMULATION_EXPIRED' })
  await assert.rejects(reserve('PNQ-01'), { code: 'SIMULATION_EXPIRED' })
})
test('transaction cancellation retries with fresh reads, infrastructure failure leaves no receipt', async () => {
  const { repo, req, snapshot, receipts } = await fixture()
  const commit = repo.commit
  let n = 0
  repo.commit = async (...args) => {
    if (++n < 3)
      classify({
        name: 'TransactionCanceledException',
        CancellationReasons: [{ Code: n === 1 ? 'TransactionConflict' : 'ConditionalCheckFailed' }],
      })
    return commit(...args)
  }
  await assert.rejects(
    retry(
      () => claim(repo, req, 'k'),
      () => {},
      () => 100,
    ),
    { code: 'TRANSACTION_CONFLICT' },
  )
  assert.equal(snapshot().slot.remaining, 1)
  assert.equal(receipts.size, 0)
  assert.equal((await retry(() => claim(repo, req, 'k'))).status, 'RESERVED')
  assert.equal(n, 3)
  for (const Code of ['ThrottlingError', undefined])
    assert.throws(
      () => classify({ name: 'TransactionCanceledException', CancellationReasons: [{ Code }] }),
      { code: 'SERVICE_UNAVAILABLE' },
    )
})

test('HTTP validation, CORS ownership and simultaneous same-key requests', async (t) => {
  const { repo, req, history, snapshot } = await fixture()
  for (const name of ['lookup', 'read', 'commit'] as const)
    t.mock.method(database, name, repo[name])
  t.mock.method(console, 'log', () => {})
  const key = randomUUID()
  const invoke = (body: unknown, path = '/claim', method = 'POST') =>
    handler({
      rawPath: path,
      version: '2.0', routeKey: '$default', rawQueryString: '', isBase64Encoded: false,
      requestContext: { http: { method } } as APIGatewayProxyEventV2['requestContext'],
      headers: { 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify(body),
    }, { getRemainingTimeInMillis: () => 9000 } as Context)
  for (const extra of [{ kg: 1 }, { delayHours: 1 }, { expectedRevision: -1 }, { runId: 'x' }])
    assert.equal((await invoke({ ...req, ...extra })).statusCode, 400)
  const results = await Promise.all(Array.from({ length: 10 }, () => invoke(req)))
  assert.equal(results[0].statusCode, 200)
  assert.equal(JSON.parse(results[0].body).status, 'RESERVED')
  assert.equal(new Set(results.map((r) => r.body)).size, 1)
  assert.equal(history.length, 3)
  assert.equal(snapshot().slot.remaining, 0)
  assert.ok(!Object.keys(results[0].headers).some(k => k.startsWith('access-control')))
  assert.equal((await invoke({ ...req, shipmentId: 'PNQ-02' })).statusCode, 409)
  assert.equal((await invoke({}, '/health', 'GET')).statusCode, 200)
})
