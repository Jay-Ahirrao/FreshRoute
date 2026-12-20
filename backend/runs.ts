import { randomUUID } from 'node:crypto'
import { scoreShipment, type Shipment } from '../src/scoring.ts'
import { shipments } from '../src/shipments.ts'
import type { Advice, AuditEvent, ErrorCode, EventsPage, Run } from '../shared/contracts.ts'

export class Failure extends Error {
  code: ErrorCode
  status: number
  constructor(code: ErrorCode, status = 409) {
    super(code.replaceAll('_', ' ').toLowerCase())
    this.code = code
    this.status = status
  }
}
export type Meta = Pick<
  Run,
  'runId' | 'createdAt' | 'expiresAt' | 'revision' | 'delayHours' | 'dataSource'
>
export type Lot = Shipment & { allocationStatus: 'OPEN' | 'RESERVED' }
export type State = Meta & Pick<Run, 'slot' | 'reservations'> & { shipments: Lot[] }
export interface RunsRepo {
  seed(state: State, event: AuditEvent): Promise<void>
  read(id: string): Promise<State | undefined>
  events(id: string, limit: number, cursor?: string): Promise<EventsPage>
  delay(meta: Meta, hours: number, event: AuditEvent): Promise<void>
}
export function audit(
  eventType: AuditEvent['eventType'],
  message: string,
  shipmentId?: string,
): AuditEvent {
  return {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    eventType,
    message,
    ...(shipmentId ? { shipmentId } : {}),
  }
}
export const now = () => Math.floor(Date.now() / 1000)
export function active<T extends Meta>(state?: T): T {
  if (!state) throw new Failure('SIMULATION_NOT_FOUND', 404)
  if (state.expiresAt <= now()) throw new Failure('SIMULATION_EXPIRED', 410)
  return state
}
export function advise(state: State, id: string): Advice {
  const lot = state.shipments.find((s) => s.id === id)
  if (!lot) throw new Failure('SHIPMENT_NOT_FOUND', 404)
  const score = scoreShipment(
    lot,
    state.delayHours,
    state.slot.remaining > 0 || lot.allocationStatus === 'RESERVED',
  )
  return {
    ...score,
    revision: state.revision,
    explanation: `${score.recommended} has the highest available net recovery at ${state.delayHours} h (INR ${score.ranked[0].netInr}, INR ${score.gainVsWaitInr} above waiting).`,
  }
}
function view(state: State, events: AuditEvent[]): Run {
  const total = state.shipments.length
  return {
    ...state,
    events,
    shipments: state.shipments.map((s) => ({ ...s, advice: advise(state, s.id) })),
    summary: { total, impacted: state.delayHours > 0 ? total : 0, reserved: state.reservations.length },
  }
}
export async function create(repo: RunsRepo) {
  const event = audit('RUN_CREATED', 'Created six simulated strawberry shipments')
  const state: State = {
    runId: randomUUID(),
    dataSource: 'SIMULATED',
    createdAt: event.timestamp,
    expiresAt: now() + 7200,
    delayHours: 0,
    revision: 0,
    shipments: shipments.map((s) => ({ ...s, allocationStatus: 'OPEN' })),
    slot: { slotId: 'REEFER01', capacity: 1, remaining: 1 },
    reservations: [],
  }
  await repo.seed(state, event)
  return view(state, [event])
}
export async function run(repo: RunsRepo, id: string, hours?: number) {
  let state = active(await repo.read(id))
  if (hours !== undefined && hours !== state.delayHours) {
    if (!Number.isFinite(hours) || hours < 0 || hours > 48) throw new Failure('INVALID_INPUT', 400)
    await repo.delay(
      state,
      hours,
      audit('DELAY_CHANGED', `Delay changed from ${state.delayHours} to ${hours} h`),
    )
    state = active(await repo.read(id))
  }
  return view(state, (await repo.events(id, 10)).events)
}
