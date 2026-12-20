import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Advice, ApiError, ClaimResponse, EventsPage, Health, Run } from '../shared/contracts.ts'
import { scoreShipment } from '../src/scoring.ts'

const url = (process.env.API_URL ?? '').replace(/\/$/, '')
assert.match(url, /^https:\/\/[a-z0-9]+\.lambda-url\.ap-south-1\.on\.aws$/)
const times: number[] = []
async function call<T>(path: string, method = 'GET', body?: unknown, key?: string, status = 200) {
  const start = performance.now()
  const res = await fetch(url + path, {
    method,
    headers: {
      origin: 'https://example.org',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  const text = await res.text()
  if (key) times.push(Math.round(performance.now() - start))
  assert.equal(res.status, status, path + ' ' + text.slice(0, 180))
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
  return JSON.parse(text) as T
}
const preflight = await fetch(url + '/claim', {
  method: 'OPTIONS',
  headers: {
    origin: 'https://example.org',
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'content-type,idempotency-key',
  },
})
// Collect database results even when the browser would block a claim.
console.log('Claim preflight', preflight.status, Object.fromEntries(preflight.headers))
assert.equal((await call<Health>('/health')).status, 'ok')
async function setup() {
  const state = await call<Run>('/runs', 'POST', {}, undefined, 201)
  assert.equal(state.shipments.length, 6)
  assert.equal(state.slot.remaining, 1)
  return call<Run>('/runs/' + state.runId + '/delay', 'PATCH', { delayHours: 12 })
}
const [a, b] = await Promise.all([setup(), setup()])
assert.notEqual(a.runId, b.runId)
assert.equal(
  (await call<Advice>('/advice?runId=' + a.runId + '&shipmentId=PNQ-01')).recommended,
  'reefer',
)
const read = (s: Run) => call<Run>('/runs/' + s.runId)
const intent = (s: Run, i: number) => ({
  runId: s.runId,
  shipmentId: s.shipments[i].id,
  slotId: 'REEFER01',
  expectedRevision: s.revision,
})
const keys = a.shipments.map(() => randomUUID())
const send = (s: Run, i: number) => call<ClaimResponse>('/claim', 'POST', intent(s, i), keys[i])
const rows: object[] = []
function report(test: string, state: Run, responses: ClaimResponse[]) {
  const ms = times.splice(0).sort((a, b) => a - b)
  const winners = new Set(responses.flatMap((r) => (r.status === 'RESERVED' ? [r.claimId] : []))).size
  rows.push({
    test,
    requests: ms.length,
    winners,
    losers: responses.filter((r) => r.status === 'REROUTED').length,
    remaining: state.slot.remaining,
    uniqueClaims: new Set(state.reservations.map((r) => r.claimId)).size,
    minMs: ms[0],
    medianMs: (ms[Math.floor((ms.length - 1) / 2)] + ms[Math.floor(ms.length / 2)]) / 2,
    maxMs: ms.at(-1),
  })
  assert.equal(state.slot.remaining, 0)
  assert.equal(state.reservations.length, 1)
}
const race = await Promise.all([0, 1, 2, 3, 4].map((i) => send(a, i)))
const winner = race.findIndex((r) => r.status === 'RESERVED')
const after = await read(a)
report('five-way', after, race)
assert.equal(race.filter((r) => r.status === 'RESERVED').length, 1)
assert.deepEqual(after.reservations[0], race[winner])
race.forEach((r, i) => {
  if (r.status === 'REROUTED')
    assert.equal(r.recommendedOption, scoreShipment(a.shipments[i], 12, false).recommended)
})
assert.equal((await read(b)).slot.remaining, 1)
await call<Run>('/runs/' + a.runId + '/delay', 'PATCH', { delayHours: 2.5 })
const repeats = await Promise.all(Array.from({ length: 10 }, () => send(a, winner)))
for (const r of repeats) assert.deepEqual(r, race[winner])
report('10 replays', await read(a), repeats)
const mismatch = await call<ApiError>('/claim', 'POST', intent(a, (winner + 1) % 5), keys[winner], 409)
assert.equal(mismatch.error.code, 'IDEMPOTENCY_KEY_REUSED')
report('key mismatch', await read(a), [])
const second = await send(b, winner)
assert.ok(second.status === 'RESERVED' && second.claimId !== after.reservations[0].claimId)
report('isolated run B', await read(b), [second])
const events = await call<EventsPage>('/runs/' + a.runId + '/events')
assert.equal(events.events.filter((e) => e.eventType === 'RESERVED').length, 1)
assert.equal(events.events.filter((e) => e.eventType === 'REROUTED').length, 4)
console.table(rows)
assert.ok(preflight.ok)
assert.equal(preflight.headers.get('access-control-allow-origin'), '*', 'Claim CORS preflight failed')
const allowed = preflight.headers.get('access-control-allow-headers')?.toLowerCase().split(/,\s*/)
for (const header of ['content-type', 'idempotency-key']) assert.ok(allowed?.includes(header), header)
assert.ok(preflight.headers.get('access-control-allow-methods')?.split(/,\s*/).includes('POST'))
