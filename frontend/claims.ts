import { request, Failure } from './api.ts'
import type { Run, ClaimRequest, ClaimResponse } from '../shared/contracts.ts'

export type Trace = {
  key: string
  body: ClaimRequest
  /** Browser monotonic timestamps (ms, relative to document timeOrigin) */
  startAt?: number
  endAt?: number
  ms?: number
  status?: number
  result?: ClaimResponse
  error?: string
  /** True only when measured live in this browser document session */
  measured?: boolean
}

export async function submit(r: Run, ids: string[], store: (rows: Trace[]) => void) {
  const rows: Trace[] = ids.map((shipmentId) => ({
    key: crypto.randomUUID(),
    body: { shipmentId, slotId: 'REEFER01', runId: r.runId, expectedRevision: r.revision },
  }))
  store(rows.map((row) => ({ ...row })))
  await Promise.allSettled(
    rows.map(async (row) => {
      const startAt = performance.now()
      row.startAt = startAt
      row.measured = true
      try {
        const res = await request<ClaimResponse>('/claim', 'POST', row.body, row.key)
        row.status = res.status
        row.result = res.value
      } catch (e) {
        row.error = (e as Error).message
        if (e instanceof Failure) row.status = e.status
      } finally {
        const endAt = performance.now()
        row.endAt = endAt
        row.ms = Math.max(1, Math.round(endAt - startAt))
      }
    }),
  )
  store(rows.map((row) => ({ ...row })))
  return rows
}
