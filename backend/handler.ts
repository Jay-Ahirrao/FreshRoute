import type { APIGatewayProxyEventV2, Context } from 'aws-lambda'
import { z } from 'zod'
import { claim, retry } from './claim.ts'
import { repo } from './db.ts'
import { active, advise, create, Failure, run } from './runs.ts'
import type { ApiError, Health } from '../shared/contracts.ts'

const uuid = z.uuid()
const query = z.strictObject({ runId: uuid, shipmentId: z.string().regex(/^PNQ-\d{2}$/) })
const request = query.extend({
  slotId: z.literal('REEFER01'),
  expectedRevision: z.int().nonnegative().optional(),
})
const page = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  cursor: z
    .string()
    .regex(/^EVENT#\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z#[a-f0-9-]{36}$/)
    .optional(),
})
const delay = z.strictObject({ delayHours: z.number().min(0).max(48) })
function json(e: APIGatewayProxyEventV2) {
  if (!e.body) return {}
  if (e.body.length > 4096 || !/^application\/json(?:;|$)/i.test(e.headers['content-type'] ?? ''))
    throw new Failure('INVALID_INPUT', 400)
  try {
    return JSON.parse(e.isBase64Encoded ? Buffer.from(e.body, 'base64').toString() : e.body) as unknown
  } catch {
    throw new Failure('INVALID_INPUT', 400)
  }
}

export async function handler(e: APIGatewayProxyEventV2, ctx: Context) {
  const start = Date.now()
  const method = e.requestContext.http.method
  const path = e.rawPath
  const params = e.queryStringParameters ?? {}
  const log: Record<string, unknown> = {
    awsRequestId: ctx.awsRequestId,
    method,
    requestId: e.requestContext.requestId,
  }
  let retries = 0
  let statusCode = 200
  async function dispatch() {
    if (method === 'GET' && path === '/health') {
      log.eventType = 'HEALTH'
      return {
        status: 'ok',
        service: 'FreshRoute',
        timestamp: new Date().toISOString(),
      } satisfies Health
    }
    if (method === 'POST' && path === '/runs') {
      z.strictObject({}).parse(json(e))
      log.eventType = 'CREATE'
      const state = await create(repo)
      log.runId = state.runId
      statusCode = 201
      return state
    }
    if (method === 'POST' && path === '/claim') {
      const req = request.parse(json(e))
      const key = uuid.parse(e.headers['idempotency-key'])
      Object.assign(log, {
        eventType: 'CLAIM',
        requestId: key,
        runId: req.runId,
        shipmentId: req.shipmentId,
      })
      const result = await claim(repo, req, key)
      log.outcome = result.status
      return result
    }
    if (method === 'GET' && path === '/advice') {
      const q = query.parse(params)
      Object.assign(log, q, { eventType: 'ADVICE' })
      return advise(active(await repo.read(q.runId)), q.shipmentId)
    }
    const route = /^\/runs\/([^/]+)(?:\/(delay|events))?$/.exec(path)
    if (route) {
      const id = uuid.parse(route[1])
      log.runId = id
      log.eventType = route[2] ?? 'READ'
      if (!route[2] && method === 'GET') return run(repo, id)
      if (route[2] === 'delay' && method === 'PATCH')
        return run(repo, id, delay.parse(json(e)).delayHours)
      if (route[2] === 'events' && method === 'GET') {
        const { limit, cursor } = page.parse(params)
        active(await repo.read(id))
        return repo.events(id, limit, cursor)
      }
    }
    throw new Failure('NOT_FOUND', 404)
  }
  let body: unknown
  try {
    body = await retry(
      dispatch,
      () => {
        retries++
      },
      () => ctx.getRemainingTimeInMillis(),
    )
  } catch (err) {
    const failure =
      err instanceof Failure
        ? err
        : err instanceof z.ZodError
          ? new Failure('INVALID_INPUT', 400)
          : new Failure('INTERNAL_ERROR', 500)
    statusCode = failure.status
    log.errorCode = failure.code
    body = { error: { code: failure.code, message: failure.message } } satisfies ApiError
  }
  console.log(JSON.stringify({ ...log, statusCode, retries, durationMs: Date.now() - start }))
  return {
    statusCode,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify(body),
  }
}
