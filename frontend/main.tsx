import React, { useState, useEffect, useRef, useMemo, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  Check,
  ChevronDown,
  CloudFog,
  Copy,
  Flag,
  GitBranch,
  RotateCcw,
  ArrowLeftRight,
  TriangleAlert,
  Plane,
  Truck,
  Warehouse,
  Store,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource-variable/newsreader'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import './style.css'
import './dashboard.css'
import { scoreShipment, type Option } from '../src/scoring.ts'
import type { Run, AuditEvent } from '../shared/contracts.ts'
import { start, request, advice, read, fresh, wait } from './api'
import { submit, type Trace } from './claims'
import {
  names,
  shortNames,
  decisionHeadlines,
  money,
  delta,
  pct,
  formatCutoff,
  formatHours,
  formatIstTime,
} from './format'
import { BreakevenChart } from './BreakevenChart'
import { RequestWaterfall } from './RequestWaterfall'

const optionIcons: Record<Option, React.FC<{ className?: string }>> = {
  wait: Plane,
  reefer: Truck,
  storage: Warehouse,
  mandi: Store,
}

const DELAY_PRESETS = [0, 6, 12, 24, 48]

function Amount({ value, plus = false }: { value: number; plus?: boolean }) {
  const [shown, setShown] = useState(value)
  const prevRef = useRef(value)

  useEffect(() => {
    const startVal = prevRef.current
    prevRef.current = value
    if (startVal === value || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const duration = 260
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(Math.round(startVal + (value - startVal) * eased))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])

  return <>{plus ? delta(shown) : money(shown)}</>
}

const healthCheck = request<{ status: string }>('/health')
  .then((r) => r.value.status === 'ok')
  .catch(() => false)

import { Overview, Navigation, useView } from './Navigation'
import { WhatIfSection } from './WhatIf'
import './views.css'
function App() {
  const view = useView()
  const lab = view === 'lab'
  const [entered, enter] = useState(view !== 'overview')
  useEffect(() => {
    if (view !== 'overview') enter(true)
    setShowWhy(false)
    setPreview(undefined)
    window.scrollTo(0, 0)
  }, [view])
  const [traces, setTraces] = useState<Trace[]>([])
  const [notes, setNotes] = useState<string[]>([])
  const [undoRunId, setUndoRunId] = useState<string>()
  const [copied, setCopied] = useState(false)
  const [showWhy, setShowWhy] = useState(false)
  const [showTech, setShowTech] = useState(false)

  const locked = useRef(false)
  const [run, setRun] = useState<Run>()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<number>()
  const [online, setOnline] = useState<boolean | null>(null)

  function announce(text: string) {
    setNotes((old) => [...old.filter((m) => m !== text), text].slice(-2))
    window.setTimeout(() => {
      setNotes((old) => old.filter((m) => m !== text))
    }, 3400)
  }

  useEffect(() => {
    if (!undoRunId) return
    const timer = window.setTimeout(() => setUndoRunId(undefined), 8000)
    return () => window.clearTimeout(timer)
  }, [undoRunId])

  useEffect(() => {
    if (!entered) return
    healthCheck.then(setOnline)
    const previous = sessionStorage.run
    let mounted = true
    start()
      .then((state) => {
        if (!mounted) return
        setRun(state)
        if (previous && previous !== state.runId) {
          announce('Previous session expired. Started a fresh simulation.')
        }
      })
      .catch((e: Error) => {
        if (mounted) setError(e.message)
      })
    return () => {
      mounted = false
    }
  }, [entered])

  // Preserve live GET /advice verification on selection changes
  useEffect(() => {
    if (!run) return
    const controller = new AbortController()
    const shipment = run.shipments[selectedIndex]
    advice(run.runId, shipment.id, controller.signal)
      .then(({ value }) => {
        if (import.meta.env.DEV) {
          const local = scoreShipment(
            shipment,
            run.delayHours,
            Boolean(run.slot.remaining) || shipment.allocationStatus === 'RESERVED',
          )
          const mismatch = local.ranked.some(
            (q) => q.netInr !== value.ranked.find((x) => x.option === q.option)?.netInr,
          )
          if (mismatch) console.warn('Scoring mismatch', shipment.id)
        }
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [run, selectedIndex])

  // Close methodology popover on Escape
  useEffect(() => {
    if (!showWhy) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowWhy(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showWhy])

  const dedupedEvents = useMemo<AuditEvent[]>(() => {
    if (!run) return []
    const seen = new Set<string>()
    const list: AuditEvent[] = []
    for (const ev of run.events) {
      if (!seen.has(ev.eventId)) {
        seen.add(ev.eventId)
        list.push(ev)
      }
    }
    return list
  }, [run?.events])

  if (view === 'overview')
    return (
      <>
        <Navigation view={view} />
        <Overview />
      </>
    )
  if (!run) {
    return (
      <div className="fr-boot" role="status">
        <div className="fr-boot-inner">
          <div className="fr-boot-brand">
            <svg width="26" height="26" viewBox="0 0 40 40" aria-hidden="true">
              <path fill="currentColor" d="M4 21Q4 5 35 4Q36 36 14 33L25 15 8 31Z" />
              <circle cx="6" cy="35" r="3" fill="currentColor" />
            </svg>
            <span>FreshRoute</span>
          </div>
          {error ? (
            <div className="fr-boot-error">
              <p>{error}</p>
              <button className="fr-btn fr-btn-primary" onClick={() => location.reload()}>
                Retry connection
              </button>
            </div>
          ) : (
            <p className="fr-boot-status">Initializing simulated Pune → Delhi corridor…</p>
          )}
        </div>
      </div>
    )
  }

  const r = run
  const lot = r.shipments[selectedIndex]
  const h = preview ?? r.delayHours
  const isPreview = preview !== undefined && preview !== r.delayHours
  const available = Boolean(r.slot.remaining) || lot.allocationStatus === 'RESERVED'
  const score = preview === undefined ? lot.advice : scoreShipment(lot, h, available)
  const top = score.ranked[0]
  const baseline = score.ranked.find((q) => q.option === 'wait')!.netInr
  const cutoff = formatCutoff(score.breakevenMinutes)
  const maxPositiveNet = Math.max(1, ...score.ranked.map((q) => Math.max(0, q.netInr)))

  const lotReservation = r.reservations.find((res) => res.shipmentId === lot.id)
  const isLotReserved = lot.allocationStatus === 'RESERVED' && Boolean(lotReservation)
  const currentTraces = traces.filter((t) => t.body.runId === r.runId)

  // Determine rerouted shipment IDs from live traces or authoritative backend events
  const reroutedIds = new Set<string>()
  for (const t of currentTraces) {
    if (t.result?.status === 'REROUTED') reroutedIds.add(t.body.shipmentId)
  }
  for (const ev of dedupedEvents) {
    if (ev.eventType === 'REROUTED' && ev.shipmentId) reroutedIds.add(ev.shipmentId)
  }

  const pair = r.shipments.slice(0, 2)
  const raceReady =
    !error &&
    !isPreview &&
    r.delayHours === 12 &&
    r.slot.remaining === 1 &&
    pair.every((s) => s.advice.recommended === 'reefer' && s.allocationStatus === 'OPEN')

  const isFogActive = r.delayHours > 0
  const isFog12 = r.delayHours === 12
  const raceSettled = r.slot.remaining === 0

  async function mutate(action: string, work: () => Promise<string>) {
    if (locked.current) return
    locked.current = true
    setBusy(action)
    setError('')
    let id = r.runId
    try {
      try {
        id = await work()
      } catch (e) {
        setError((e as Error).message)
        id = sessionStorage.run || id
      }
      const state = await read(id)
      if (state.slot.remaining < 0 || state.reservations.length > 1) {
        throw new Error('Inventory invariant failed')
      }
      setRun(state)
      sessionStorage.run = id
      if (action === 'undo') announce('Previous simulation restored.')
    } catch (e) {
      setError('Could not verify latest simulation state. ' + (e as Error).message)
    } finally {
      setPreview(undefined)
      locked.current = false
      setBusy('')
    }
  }

  function changeDelay(hours: number, action = 'delay') {
    setPreview(undefined)
    if (hours !== r.delayHours) {
      void mutate(action, async () => {
        await Promise.all([
          request('/runs/' + r.runId + '/delay', 'PATCH', { delayHours: hours }),
          wait(180),
        ])
        return r.runId
      })
    }
  }

  function runClaim(ids: string[]) {
    void mutate(ids.length === 2 ? 'race' : 'manual', async () => {
      const rows = await submit(r, ids, (snapshot) => {
        setTraces(snapshot)
      })
      const firstErr = rows.find((x) => x.error)
      if (firstErr) {
        setError('Claim response incomplete. Reconciled against server. ' + firstErr.error)
      }
      return r.runId
    })
  }

  function resetRun(replay = false) {
    void mutate('reset', async () => {
      const next = await fresh()
      if (replay) {
        await request('/runs/' + next.runId + '/delay', 'PATCH', { delayHours: 12 })
      }
      setUndoRunId(replay ? undefined : r.runId)
      setTraces([])
      setSelectedIndex(0)
      setShowWhy(false)
      return next.runId
    })
  }

  async function copyRunId() {
    try {
      await navigator.clipboard.writeText(r.runId)
      announce('Run ID copied to clipboard.')
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('Unable to copy automatically. Select the run ID inside Details.')
    }
  }

  const reservationDiffersFromModel =
    isLotReserved && (top.option !== 'reefer' || isPreview || r.revision !== lotReservation?.revision)

  return (
    <div className={`fr-shell ${busy === 'race' ? 'is-racing' : ''}`}>
      <Navigation view={view} />
      <header className="fr-header">
        <div className="fr-header-left">
          <span className="fr-corridor">
            Pune <ArrowRight size={17} /> Delhi
          </span>
          <span className="fr-sim-tag">SIMULATED DATA</span>
        </div>
        <div className="fr-header-right">
          {!lab && (
            <button
              className={`fr-fog-btn ${isFogActive ? 'is-active' : 'fr-btn-primary'}`}
              disabled={Boolean(busy) || isFog12}
              onClick={() => changeDelay(12, 'fog')}
              title={
                isFog12
                  ? 'Delhi fog shutdown is active at 12h'
                  : 'Set Delhi airport fog delay to 12 hours'
              }
            >
              <CloudFog className="fr-ico-sm" />
              <span>
                {busy === 'fog'
                  ? 'Applying fog…'
                  : isFog12
                    ? 'Delhi fog active · 12h'
                    : isFogActive
                      ? `Delhi fog · ${formatHours(r.delayHours)} (set 12h)`
                      : 'Simulate Delhi Fog Shutdown'}
              </span>
            </button>
          )}

          <span
            className={`fr-api-status fr-mono ${online === true ? 'is-ok' : ''}`}
            title="Live backend health"
          >
            <span className="fr-status-dot" aria-hidden="true" />
            <span className="fr-api-label">
              {online === null ? 'Checking' : online ? 'API connected' : 'Offline'}
            </span>
          </span>

          <button
            className="fr-btn fr-btn-ghost fr-reset-btn"
            disabled={Boolean(busy)}
            onClick={() => resetRun(false)}
            aria-label="Reset simulation"
          >
            <RotateCcw className="fr-ico-sm" />
            <span className="fr-reset-label">Reset</span>
          </button>
        </div>
      </header>

      {/* Inline error banner if active */}
      {error && (
        <div className="fr-error-bar" role="alert">
          <TriangleAlert className="fr-ico-sm" />
          <span>{error}</span>
          <button className="fr-error-action" onClick={() => location.reload()}>
            Reload state
          </button>
        </div>
      )}

      {/* ─── THREE-COLUMN OPERATIONS BOARD ─── */}
      <main className={lab ? 'fr-board lab' : 'fr-board ops'}>
        {!lab ? (
          <>
            {' '}
            <aside className="fr-surface fr-manifest" aria-label="Cargo manifest">
              <div className="fr-manifest-head">
                <div>
                  <div className="fr-eyebrow">Cargo manifest</div>
                  <div className="fr-manifest-title-row">
                    <h2 className="fr-section-title">Shipments</h2>
                    <span className="fr-mono fr-count">{r.shipments.length}</span>
                  </div>
                  <p className="fr-manifest-sub">Strawberries · Starting quality</p>
                </div>
              </div>

              <div className="fr-manifest-list" role="listbox" aria-label="Select shipment">
                {r.shipments.map((s, idx) => {
                  const isSelected = idx === selectedIndex
                  const res = r.reservations.find((x) => x.shipmentId === s.id)
                  const isReserved = s.allocationStatus === 'RESERVED' && Boolean(res)
                  const isRerouted = !isReserved && reroutedIds.has(s.id) && r.slot.remaining === 0
                  const displayedNet = isReserved && res ? res.netInr : s.advice.ranked[0].netInr

                  let statusText = shortNames[s.advice.recommended]
                  let statusTone = 'neutral'
                  if (isReserved) {
                    statusText = 'RESERVED · Reefer'
                    statusTone = 'teal'
                  } else if (isRerouted) {
                    statusText = `Rerouted · ${shortNames[s.advice.recommended]}`
                    statusTone = 'amber'
                  }

                  return (
                    <button
                      key={s.id}
                      role="option"
                      aria-selected={isSelected}
                      disabled={Boolean(busy)}
                      className={`fr-lot-row ${isSelected ? 'is-selected' : ''} ${isReserved ? 'is-reserved' : ''}`}
                      onClick={() => {
                        setSelectedIndex(idx)
                        setShowWhy(false)
                      }}
                    >
                      <div className="fr-lot-top">
                        <span className="fr-lot-id fr-mono">{s.id}</span>
                        <span className="fr-lot-net fr-mono">{money(displayedNet)}</span>
                      </div>
                      <div className="fr-lot-bottom">
                        <span className="fr-lot-meta fr-mono">
                          {s.kg} kg · {pct(s.quality)}
                        </span>
                        <span className={`fr-lot-status is-${statusTone}`}>{statusText}</span>
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="fr-manifest-foot">
                <div>
                  <span className="fr-foot-label">DELAY</span>
                  <span className={`fr-mono fr-foot-val ${isFogActive ? 'is-amber' : ''}`}>
                    {formatHours(r.delayHours)}
                  </span>
                </div>
                <div>
                  <span className="fr-foot-label">REEFER</span>
                  <span className={`fr-mono fr-foot-val ${r.slot.remaining === 0 ? 'is-teal' : ''}`}>
                    {r.slot.remaining} / {r.slot.capacity}
                  </span>
                </div>
                <div>
                  <span className="fr-foot-label">OPEN</span>
                  <span className="fr-mono fr-foot-val">{r.summary.total - r.summary.reserved}</span>
                </div>
              </div>
            </aside>
            {/* CENTER COLUMN (46%): EDITORIAL DECISION WORKSPACE */}
            <article className="fr-surface fr-workspace" aria-label="Decision workspace">
              {/* REGION A: Decision Summary */}
              <section className="fr-decision">
                <div className="fr-decision-eyebrow-row">
                  <div className="fr-decision-eyebrow-group">
                    {isLotReserved ? (
                      <span className="fr-eyebrow fr-eyebrow-teal">
                        <span className="fr-dot-teal" aria-hidden="true" />
                        RESERVED · <span className="fr-mono">{lot.id}</span>
                      </span>
                    ) : (
                      <span className="fr-eyebrow">
                        RECOMMENDATION · <span className="fr-mono">{lot.id}</span>
                      </span>
                    )}
                    {isPreview && (
                      <span className="fr-preview-badge fr-mono">
                        Preview at {formatHours(h)} · Saved delay {formatHours(r.delayHours)}
                      </span>
                    )}
                  </div>

                  <button
                    className="fr-why-toggle"
                    aria-expanded={showWhy}
                    onClick={() => setShowWhy((v) => !v)}
                  >
                    <span>Explanation</span>
                    <ChevronDown className={`fr-ico-xs fr-chevron ${showWhy ? 'is-open' : ''}`} />
                  </button>
                </div>

                <div className="fr-decision-hero">
                  <div className="fr-decision-headline-col">
                    <h1 className="fr-headline">
                      {isLotReserved ? 'Refrigerated truck confirmed.' : decisionHeadlines[top.option]}
                    </h1>
                    <p className="fr-decision-sub">
                      {isLotReserved && lotReservation ? (
                        <>
                          <span>Locked reservation on slot </span>
                          <span className="fr-mono">REEFER01</span>
                          <span>.</span>
                          {reservationDiffersFromModel ? (
                            <span className="fr-model-note">
                              {' '}
                              Current model preference at {formatHours(h)}: {names[top.option]} (
                              {money(top.netInr)}).
                            </span>
                          ) : (
                            <>
                              {' '}
                              <span className="fr-mono">
                                {money(Math.max(0, lotReservation.netInr - baseline))}
                              </span>{' '}
                              more than waiting.
                            </>
                          )}
                        </>
                      ) : top.option === 'wait' ? (
                        <>Optimal recovery option at {formatHours(h)} delay.</>
                      ) : (
                        <>
                          <span className="fr-mono">{money(score.gainVsWaitInr)}</span> more than
                          waiting.
                        </>
                      )}
                    </p>
                  </div>

                  <div className="fr-decision-figure-col">
                    <div className={`fr-primary-figure fr-mono ${isLotReserved ? 'is-teal' : ''}`}>
                      <Amount
                        value={isLotReserved && lotReservation ? lotReservation.netInr : top.netInr}
                      />
                    </div>
                    <div className={`fr-figure-caption ${isLotReserved ? 'is-teal' : ''}`}>
                      {isLotReserved ? 'CONFIRMED RESERVATION' : 'ESTIMATED NET RECOVERY'}
                    </div>
                  </div>
                </div>

                <div className="fr-meta-strip">
                  <div className="fr-meta-item">
                    <span className="fr-meta-label">ARRIVAL QUALITY</span>
                    <span className="fr-mono fr-meta-val">{pct(top.quality)}</span>
                  </div>
                  <div className="fr-meta-item">
                    <span className="fr-meta-label">BREAKEVEN</span>
                    <span className="fr-mono fr-meta-val">{cutoff}</span>
                  </div>
                  <div className="fr-meta-item">
                    <span className="fr-meta-label">WEIGHT</span>
                    <span className="fr-mono fr-meta-val">{lot.kg} kg</span>
                  </div>
                  <div className="fr-meta-item">
                    <span className="fr-meta-label">{isPreview ? 'PREVIEW DELAY' : 'DELAY'}</span>
                    <span className={`fr-mono fr-meta-val ${isPreview ? 'is-amber' : ''}`}>
                      {formatHours(h)}
                    </span>
                  </div>

                  <div className="fr-meta-actions">
                    <button
                      className="fr-whatif-jump"
                      type="button"
                      onClick={() =>
                        document.getElementById('what-if')?.scrollIntoView({ behavior: 'smooth' })
                      }
                    >
                      What if? ↓
                    </button>
                    {top.option === 'reefer' && !isLotReserved && (
                      <a href="#lab" className="open-lab">
                        Open Allocation Lab ↗
                      </a>
                    )}
                    {r.slot.remaining > 0 && !isLotReserved && (
                      <button
                        className="fr-btn fr-btn-inline-claim"
                        disabled={Boolean(busy) || Boolean(error) || isPreview}
                        onClick={() => runClaim([lot.id])}
                        title={
                          isPreview
                            ? 'Apply delay before claiming'
                            : `Reserve sole reefer slot for ${lot.id}`
                        }
                      >
                        Claim slot
                      </button>
                    )}
                  </div>
                </div>

                {showWhy && (
                  <div className="fr-why-popover" role="region" aria-label="Recommendation explanation">
                    <p>
                      <strong>Model basis ({formatHours(h)} delay):</strong> {names[top.option]} yields
                      the highest feasible net recovery:{' '}
                      <span className="fr-mono">{money(top.grossInr)}</span> gross revenue minus{' '}
                      <span className="fr-mono">{money(top.costInr)}</span> incremental cost ={' '}
                      <span className="fr-mono">{money(top.netInr)}</span>. Quality decays exponentially
                      with exposure (
                      {top.legs.map((l) => `${formatHours(l.hours)} at ${l.celsius}°C`).join(' → ')}
                      ).
                    </p>
                  </div>
                )}
              </section>

              <hr className="fr-rule" />

              {/* REGION B: Financial Comparison Table */}
              <section className="fr-compare" aria-label="Financial comparison">
                <div className="fr-compare-head">
                  <span>ROUTE</span>
                  <span className="fr-num fr-compare-quality">QUALITY</span>
                  <span className="fr-num fr-compare-cost">COST</span>
                  <span className="fr-num">NET RECOVERY</span>
                  <span className="fr-num">VS WAIT</span>
                </div>

                <div className="fr-compare-body">
                  {score.ranked.map((q, idx) => {
                    const isRecommended = idx === 0 && q.available
                    const isConfirmedOption = isLotReserved && q.option === 'reefer'
                    const barWidth = Math.max(
                      0,
                      Math.min(100, (Math.max(0, q.netInr) / maxPositiveNet) * 100),
                    )
                    const Icon = optionIcons[q.option]
                    const diff = q.netInr - baseline

                    return (
                      <div
                        key={q.option}
                        className={`fr-compare-row ${isRecommended ? 'is-recommended' : ''} ${!q.available ? 'is-unavailable' : ''} ${isConfirmedOption ? 'is-confirmed' : ''}`}
                      >
                        <div className="fr-compare-route">
                          <span
                            className={`fr-route-marker ${isConfirmedOption ? 'is-teal' : isRecommended ? 'is-active' : ''}`}
                            aria-hidden="true"
                          />
                          <Icon className="fr-ico-xs fr-route-icon" />
                          <span className="fr-route-name">{names[q.option]}</span>
                          {!q.available && <span className="fr-tag-muted fr-mono">FULL</span>}
                          {isConfirmedOption && <span className="fr-tag-teal fr-mono">LOCKED</span>}
                        </div>

                        <span className="fr-num fr-mono fr-compare-quality">{pct(q.quality)}</span>
                        <span className="fr-num fr-mono fr-muted fr-compare-cost">
                          {money(q.costInr)}
                        </span>

                        <div className="fr-num fr-net-cell">
                          <span
                            className={`fr-net-bar ${isRecommended || isConfirmedOption ? 'is-teal' : ''}`}
                            style={{ width: `${barWidth}%` }}
                            aria-hidden="true"
                          />
                          <span className="fr-mono fr-net-val">{money(q.netInr)}</span>
                        </div>

                        <span
                          className={`fr-num fr-mono fr-diff-cell ${diff > 0 && q.available ? 'is-pos' : ''}`}
                        >
                          {q.option === 'wait' ? '—' : delta(diff)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>

              <hr className="fr-rule" />

              {/* REGION C: Signature Breakeven Chart + Docked Controls */}
              <section className="fr-chart-section" aria-label="Breakeven analysis chart">
                <div className="fr-chart-header">
                  <span className="fr-eyebrow">NET RECOVERY BY DELAY</span>
                  <span className="fr-mono fr-chart-meta">
                    Breakeven: <strong>{cutoff}</strong> · 0–48h horizon
                  </span>
                </div>

                <div className="fr-chart-wrap">
                  <BreakevenChart
                    lot={lot}
                    available={available}
                    h={h}
                    minutes={score.breakevenMinutes}
                    best={top.option}
                  />
                </div>

                <div className="fr-delay-dock">
                  <div className="fr-slider-group">
                    <span className="fr-eyebrow fr-slider-label">{isPreview ? 'PREVIEW' : 'DELAY'}</span>
                    <input
                      className="fr-slider"
                      aria-label="Delhi fog delay in hours"
                      type="range"
                      min={0}
                      max={48}
                      step={0.5}
                      value={h}
                      disabled={Boolean(busy)}
                      onChange={(e) => setPreview(+e.target.value)}
                      onPointerUp={(e) => changeDelay(+e.currentTarget.value)}
                      onKeyUp={(e) => changeDelay(+e.currentTarget.value)}
                      onBlur={() => setPreview(undefined)}
                    />
                    <span className="fr-mono fr-slider-readout">{formatHours(h)}</span>
                  </div>

                  <div className="fr-presets" role="group" aria-label="Delay hour presets">
                    {DELAY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        disabled={Boolean(busy)}
                        aria-pressed={h === preset}
                        className={`fr-preset-btn fr-mono ${h === preset ? 'is-active' : ''}`}
                        onClick={() => changeDelay(preset)}
                      >
                        {preset}h
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </article>
          </>
        ) : (
          <div className="fr-right-col">
            <section
              className="fr-surface fr-race-panel"
              aria-label="Concurrent reservation demonstration"
            >
              <div className="fr-race-top-row">
                <span className="fr-eyebrow">{isFogActive ? 'Delhi fog · '+formatHours(r.delayHours)+' delay' : 'Delhi · No delay'}</span>
                <span className={`fr-capacity fr-mono ${r.slot.remaining === 0 ? 'is-empty' : ''}`}>
                  <span>REEFER CAPACITY</span>
                  <strong>
                    {r.slot.remaining} / {r.slot.capacity}
                  </strong>
                </span>
              </div>

              <h2 className="fr-race-heading">Two shipments. One refrigerated slot.</h2>
              <p className="fr-race-sub">
                Both shipments need the same resource. See how FreshRoute prevents double booking.
              </p>

              {/* Side-by-side participants */}
              <div className="fr-participants" aria-live="polite">
                {pair.map((s) => {
                  const res = r.reservations.find((x) => x.shipmentId === s.id)
                  const traceRow = currentTraces.find((t) => t.body.shipmentId === s.id)
                  const outcome =
                    res || (traceRow?.result?.status === 'REROUTED' ? traceRow.result : undefined)
                  const isPending = busy === 'race' || (busy === 'manual' && Boolean(traceRow))
                  const isWon = outcome?.status === 'RESERVED'
                  const isLost = outcome?.status === 'REROUTED'

                  const waitNet = s.advice.ranked.find((q) => q.option === 'wait')!.netInr
                  const reeferOption = s.advice.ranked.find((q) => q.option === 'reefer')!

                  return (
                    <div
                      key={s.id}
                      className={`fr-participant ${isPending ? 'is-pending' : isWon ? 'is-won' : isLost ? 'is-lost' : ''}`}
                    >
                      <div className="fr-part-head">
                        <span className="fr-mono fr-part-id">{s.id}</span>
                        <span className="fr-mono fr-part-kg">{s.kg} kg</span>
                      </div>

                      {isPending ? (
                        <div className="fr-part-body">
                          <span className="fr-part-badge is-neutral fr-mono">PENDING</span>
                          <p className="fr-part-note">POST /claim in flight…</p>
                          <div className="fr-pending-bar" aria-hidden="true" />
                        </div>
                      ) : isWon && outcome ? (
                        <div className="fr-part-body">
                          <span className="fr-part-badge is-teal fr-mono">
                            <Check className="fr-ico-xs" /> RESERVED
                          </span>
                          <p className="fr-part-note">Reefer confirmed</p>
                          <div className="fr-part-amount fr-mono">{money(outcome.netInr)}</div>
                          {r.revision === outcome.revision && (
                            <div className="fr-part-delta fr-mono">
                              {delta(outcome.netInr - waitNet)} vs wait
                            </div>
                          )}
                        </div>
                      ) : isLost && outcome ? (
                        <div className="fr-part-body">
                          <span className="fr-part-badge is-amber fr-mono">
                            <ArrowLeftRight className="fr-ico-xs" /> REROUTED
                          </span>
                          <p className="fr-part-note">
                            Recommended: {shortNames[outcome.recommendedOption]}
                          </p>
                          <div className="fr-part-amount fr-mono">{money(outcome.netInr)}</div>
                          {r.revision === outcome.revision && (
                            <div className="fr-part-delta fr-mono">
                              {delta(outcome.netInr - waitNet)} vs wait
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="fr-part-body">
                          <span
                            className={`fr-part-badge fr-mono ${raceReady ? 'is-ready' : 'is-neutral'}`}
                          >
                            {raceReady ? 'READY' : !r.slot.remaining ? 'CLOSED' : 'WAITING'}
                          </span>
                          <p className="fr-part-note">
                            {raceReady
                              ? 'Prefers reefer truck'
                              : !r.slot.remaining
                                ? 'Slot unavailable'
                                : 'Awaiting Delhi fog'}
                          </p>
                          <div className="fr-part-amount fr-mono">
                            {money(raceReady ? reeferOption.netInr : s.advice.ranked[0].netInr)}
                          </div>
                          <div className="fr-part-delta fr-mono">
                            {raceReady
                              ? `${delta(reeferOption.netInr - waitNet)} vs wait`
                              : `At ${formatHours(r.delayHours)}: ${shortNames[s.advice.recommended]}`}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Flagship action control */}
              {r.slot.remaining > 0 ? (
                <button
                  className={`fr-race-cta ${raceReady || !isFog12 ? 'fr-btn-primary' : 'is-disabled'}`}
                  disabled={(isFog12 && !raceReady) || Boolean(busy) || isPreview}
                  onClick={() => (isFog12 ? runClaim(pair.map((s) => s.id)) : changeDelay(12, 'fog'))}
                >
                  <GitBranch className="fr-ico-sm" />
                  <span>
                    {busy === 'race'
                      ? 'Dispatching concurrent claims…'
                      : isPreview
                        ? 'Apply delay change first'
                        : !isFog12
                          ? 'Prepare 12h fog scenario'
                          : 'Run simultaneous claims'}
                  </span>
                </button>
              ) : (
                <button
                  className="fr-race-cta fr-btn-replay"
                  disabled={Boolean(busy)}
                  onClick={() => resetRun(true)}
                >
                  <RotateCcw className="fr-ico-sm" />
                  <span>Replay with fresh inventory</span>
                </button>
              )}

              {/* Real browser timing waterfall */}
              <RequestWaterfall traces={currentTraces} pending={busy === 'race'} />
            </section>

            {/* ACTIVITY HISTORY */}
            <section className="fr-surface fr-activity" aria-label="Activity history">
              <div className="fr-activity-head">
                <div className="fr-activity-head-left">
                  <span className="fr-eyebrow">ACTIVITY HISTORY</span>
                  <span className="fr-mono fr-tz">IST</span>
                </div>
                <button
                  className="fr-tech-toggle"
                  aria-expanded={showTech}
                  onClick={() => setShowTech((v) => !v)}
                >
                  <span>Technical details</span>
                  <ChevronDown className={`fr-ico-xs fr-chevron ${showTech ? 'is-open' : ''}`} />
                </button>
              </div>

              {showTech && (
                <div className="fr-tech-drawer">
                  <p>
                    AWS Lambda submits a DynamoDB transaction for each claim. Conditional writes require
                    an open shipment, matching delay revision and positive capacity. The slot,
                    reservation and idempotency receipt commit together. Retries reuse the same key. When
                    capacity runs out, the model ranks the remaining routes.
                  </p>
                  <div className="fr-tech-row">
                    <span className="fr-muted">Run ID</span>
                    <code className="fr-mono fr-tech-code">{r.runId}</code>
                    <button className="fr-copy-btn" onClick={copyRunId} aria-label="Copy run ID">
                      <Copy className="fr-ico-xs" />
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="fr-tech-row">
                    <span className="fr-muted">Revision</span>
                    <span className="fr-mono">{r.revision}</span>
                    <span className="fr-muted fr-tech-sep">· DynamoDB TransactWriteItems</span>
                  </div>
                  {currentTraces.map((t) => (
                    <div key={t.key} className="fr-tech-trace fr-mono">
                      {t.body.shipmentId} · HTTP {t.status ?? '—'} · {t.ms ?? '—'} ms · key{' '}
                      {t.key.slice(0, 8)}
                      {t.result?.status === 'RESERVED' ? ` · ${t.result.claimId.slice(0, 12)}` : ''}
                    </div>
                  ))}
                </div>
              )}

              <div className="fr-events-scroll">
                {dedupedEvents.map((ev) => {
                  const Icon = {
                    RUN_CREATED: Flag,
                    DELAY_CHANGED: CloudFog,
                    RESERVED: Check,
                    REROUTED: ArrowLeftRight,
                  }[ev.eventType]
                  const tone =
                    ev.eventType === 'RESERVED'
                      ? 'is-teal'
                      : ev.eventType === 'REROUTED' || ev.eventType === 'DELAY_CHANGED'
                        ? 'is-amber'
                        : ''
                  return (
                    <div key={ev.eventId} className="fr-event-row">
                      <span className={`fr-event-icon ${tone}`} aria-hidden="true">
                        <Icon className="fr-ico-xs" />
                      </span>
                      <div className="fr-event-content">
                        <div className="fr-event-title">
                          {ev.shipmentId ? (
                            <span className="fr-mono">{ev.shipmentId}</span>
                          ) : (
                            'Simulation'
                          )}{' '}
                          ·{' '}
                          {
                            {
                              RUN_CREATED: 'run created',
                              DELAY_CHANGED: 'delay updated',
                              RESERVED: 'reservation confirmed',
                              REROUTED: 'rerouted to fallback',
                            }[ev.eventType]
                          }
                        </div>
                        <div className="fr-event-msg">{ev.message}</div>
                      </div>
                      <time className="fr-mono fr-event-time">{formatIstTime(ev.timestamp)}</time>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </main>

      {!lab && <WhatIfSection run={r} activeLotId={lot.id} />}

      {/* Subtle status / undo toast */}
      {(notes.length > 0 || undoRunId) && (
        <div className="fr-toasts" role="status" aria-live="polite">
          {notes.map((n) => (
            <div key={n} className="fr-toast">
              {n}
            </div>
          ))}
          {undoRunId && (
            <div className="fr-toast">
              <span>New simulation started.</span>
              <button
                className="fr-toast-action"
                disabled={Boolean(busy)}
                onClick={() =>
                  mutate('undo', async () => {
                    const prev = undoRunId
                    setUndoRunId(undefined)
                    return prev
                  })
                }
              >
                Undo
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
