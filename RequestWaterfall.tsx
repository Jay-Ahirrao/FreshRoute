import type { Trace } from './claims'

export function RequestWaterfall({
  traces,
  pending,
}: {
  traces: Trace[]
  pending: boolean
}) {
  const measured = traces.filter((t) => t.measured && typeof t.startAt === 'number')
  if (!measured.length) {
    return (
      <div className="fr-waterfall-empty">
        <span>Request timing · Measured in browser</span>
        <span className="fr-muted">No live race dispatched in this session</span>
      </div>
    )
  }

  const earliestStart = Math.min(...measured.map((t) => t.startAt as number))
  const completed = measured.filter((t) => typeof t.endAt === 'number')
  const rawSpan = completed.length
    ? Math.max(...completed.map((t) => (t.endAt as number) - earliestStart))
    : 100
  const axisMax = Math.max(10, Math.ceil(rawSpan / 10) * 10)
  const midTick = Math.round(axisMax / 2)

  return (
    <div className="fr-waterfall" aria-label="Concurrent claim request timing waterfall">
      <div className="fr-waterfall-head">
        <span>Request timing · Measured in browser</span>
        <span className="fr-mono fr-waterfall-span">
          {pending ? 'In flight…' : `${Math.round(rawSpan)} ms span`}
        </span>
      </div>

      <div className="fr-waterfall-rows">
        {measured.map((t) => {
          const offset = Math.max(0, (t.startAt as number) - earliestStart)
          const hasEnd = typeof t.endAt === 'number'
          const dur = hasEnd ? Math.max(1, (t.endAt as number) - (t.startAt as number)) : axisMax * 0.45
          const leftPct = Math.min(96, (offset / axisMax) * 100)
          const widthPct = Math.max(3, Math.min(100 - leftPct, (dur / axisMax) * 100))
          const outcome = t.result?.status
          const barClass = !hasEnd
            ? 'is-pending'
            : outcome === 'RESERVED'
              ? 'is-won'
              : outcome === 'REROUTED'
                ? 'is-lost'
                : 'is-error'

          return (
            <div key={t.key} className="fr-wf-row">
              <span className="fr-wf-id fr-mono">{t.body.shipmentId}</span>
              <div className="fr-wf-track">
                <span className="fr-wf-gridline" style={{ left: '50%' }} aria-hidden="true" />
                <div
                  className={`fr-wf-bar ${barClass}`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  title={
                    hasEnd
                      ? `${t.body.shipmentId}: +${offset.toFixed(2)}ms start, ${t.ms}ms duration${outcome ? ` (${outcome})` : ''}`
                      : `${t.body.shipmentId}: request in flight`
                  }
                />
              </div>
              <span className="fr-wf-ms fr-mono">{hasEnd ? `${t.ms} ms` : '…'}</span>
            </div>
          )
        })}
      </div>

      <div className="fr-wf-axis fr-mono" aria-hidden="true">
        <span />
        <div className="fr-wf-axis-scale">
          <span>0</span>
          <span>{midTick} ms</span>
          <span>{axisMax} ms</span>
        </div>
        <span />
      </div>
    </div>
  )
}
