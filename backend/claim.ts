import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { AuditEvent, ClaimRequest, ClaimResponse, ErrorCode } from '../shared/contracts.ts'
import { scoreShipment } from '../src/scoring.ts'
import { active, audit, Failure, now, type State } from './runs.ts'

type Result = ClaimResponse | { error: ErrorCode }
export type Receipt = { fingerprint: string; result: Result; expiresAt: number }
export interface ClaimRepo {
  lookup(id: string, key: string): Promise<Receipt | undefined>
  read(id: string): Promise<State | undefined>
  commit(
    state: State,
    request: ClaimRequest,
    key: string,
    receipt: Receipt,
    event?: AuditEvent,
  ): Promise<void>
}
function deliver(result: Result) {
  if ('error' in result)
    throw new Failure(result.error, result.error === 'SHIPMENT_NOT_FOUND' ? 404 : 409)
  return result
}
function decide(state: State, req: ClaimRequest): Result {
  const { shipmentId, expectedRevision } = req
  const { revision, delayHours, slot } = state
  const lot = state.shipments.find((s) => s.id === shipmentId)
  if (!lot) return { error: 'SHIPMENT_NOT_FOUND' }
  if (expectedRevision !== undefined && expectedRevision !== revision)
    return { error: 'STALE_SIMULATION_REVISION' }
  if (lot.allocationStatus !== 'OPEN') return { error: 'ALREADY_ALLOCATED' }
  const score = scoreShipment(lot, delayHours, slot.remaining > 0)
  const base = { shipmentId, revision, remainingCapacity: 0, dataSource: 'SIMULATED' } as const
  if (!slot.remaining)
    return {
      ...base,
      status: 'REROUTED',
      reason: 'CAPACITY_EXHAUSTED',
      recommendedOption: score.recommended,
      netInr: score.ranked[0].netInr,
    }
  return {
    ...base,
    status: 'RESERVED',
    allocatedOption: 'reefer',
    claimId: randomUUID(),
    createdAt: new Date().toISOString(),
    netInr: score.ranked.find((q) => q.option === 'reefer')!.netInr,
  }
}
export async function claim(repo: ClaimRepo, req: ClaimRequest, key: string) {
  const { runId, shipmentId, slotId, expectedRevision } = req
  const fingerprint = JSON.stringify([runId, shipmentId, slotId, expectedRevision ?? null])
  const saved = await repo.lookup(runId, key)
  if (saved) {
    if (saved.expiresAt <= now()) throw new Failure('SIMULATION_EXPIRED', 410)
    if (saved.fingerprint !== fingerprint) throw new Failure('IDEMPOTENCY_KEY_REUSED')
    return deliver(saved.result)
  }
  const state = active(await repo.read(runId))
  const result = decide(state, req)
  const event =
    'error' in result
      ? undefined
      : audit(
          result.status,
          result.status === 'RESERVED'
            ? 'Reefer reserved'
            : `Capacity exhausted. Recommended ${result.recommendedOption}`,
          shipmentId,
        )
  await repo.commit(state, req, key, { fingerprint, result, expiresAt: state.expiresAt }, event)
  return deliver(result)
}

// Restart the entire operation so a competing commit is observed before deciding again.
export async function retry<T>(work: () => Promise<T>, onRetry = () => {}, remaining = () => 9000) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work()
    } catch (err) {
      if (
        !(err instanceof Failure) ||
        err.code !== 'TRANSACTION_CONFLICT' ||
        attempt >= 5 ||
        remaining() < 1500
      )
        throw err
      onRetry()
      await sleep(10 + Math.random() * 20 * 2 ** attempt)
    }
  }
}
