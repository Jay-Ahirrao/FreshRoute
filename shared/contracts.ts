import type { Shipment, Option, scoreShipment } from '../src/scoring.ts'

export type Health = { status: 'ok'; service: 'FreshRoute'; timestamp: string }
export type DelayRequest = { delayHours: number }
export type AdviceQuery = { runId: string; shipmentId: string }
export type Advice = ReturnType<typeof scoreShipment> & { revision: number; explanation: string }
export type ClaimRequest = AdviceQuery & { slotId: 'REEFER01'; expectedRevision?: number }
type Outcome = {
  shipmentId: string
  remainingCapacity: 0
  dataSource: 'SIMULATED'
  netInr: number
  revision: number
}
export type Reservation = Outcome & {
  status: 'RESERVED'
  allocatedOption: 'reefer'
  claimId: string
  createdAt: string
}
export type ClaimResponse =
  | Reservation
  | (Outcome & {
      status: 'REROUTED'
      reason: 'CAPACITY_EXHAUSTED'
      recommendedOption: Option
    })
export type ErrorCode =
  | 'ALREADY_ALLOCATED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'SIMULATION_EXPIRED'
  | 'SIMULATION_NOT_FOUND'
  | 'SHIPMENT_NOT_FOUND'
  | 'STALE_SIMULATION_REVISION'
  | 'INVALID_INPUT'
  | 'TRANSACTION_CONFLICT'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  | 'NOT_FOUND'
export type ApiError = { error: { code: ErrorCode; message: string } }
export type AuditEvent = {
  eventId: string
  timestamp: string
  shipmentId?: string
  message: string
  eventType: 'RUN_CREATED' | 'DELAY_CHANGED' | 'RESERVED' | 'REROUTED'
}
export type EventsQuery = { limit?: number; cursor?: string }
export type EventsPage = { events: AuditEvent[]; nextCursor?: string }
export type Run = {
  runId: string
  dataSource: 'SIMULATED'
  createdAt: string
  expiresAt: number
  delayHours: number
  revision: number
  shipments: (Shipment & { allocationStatus: 'OPEN' | 'RESERVED'; advice: Advice })[]
  slot: { slotId: 'REEFER01'; capacity: 1; remaining: number }
  reservations: Reservation[]
  events: AuditEvent[]
  summary: { total: number; impacted: number; reserved: number }
}
