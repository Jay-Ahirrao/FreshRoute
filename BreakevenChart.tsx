import React, { useMemo, useRef, useEffect, useState } from 'react'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  ReferenceLine,
  ReferenceArea,
  CartesianGrid,
  Tooltip,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
} from 'recharts'
import { scoreShipment, type Option } from '../src/scoring.ts'
import type { Run } from '../shared/contracts.ts'
import { money, shortMoney, shortNames, names, optionOrder, formatHours } from './format'

type ChartPoint = {
  hour: number
  wait: number
  reefer: number
  storage: number
  mandi: number
}

type OptimalBand = {
  option: Option
  start: number
  end: number
}

const inactiveStroke: Record<Option, string> = {
  wait: '#334155',
  reefer: '#64748b',
  storage: '#475569',
  mandi: '#94a3b8',
}

const inactiveDash: Record<Option, string | undefined> = {
  wait: undefined,
  reefer: '6 4',
  storage: '11 4',
  mandi: '2 3',
}

const bandFill: Record<Option, string> = {
  wait: 'rgba(15, 23, 42, 0.025)',
  reefer: 'rgba(15, 118, 110, 0.055)',
  storage: 'rgba(15, 23, 42, 0.048)',
  mandi: 'rgba(180, 83, 9, 0.045)',
}

const PREFERRED_TICKS = [20000, 40000, 60000, 80000, 100000]
const X_TICKS = [0, 6, 12, 18, 24, 30, 36, 42, 48]

function computeYScale(data: ChartPoint[]) {
  let min = Infinity
  let max = -Infinity
  for (const pt of data) {
    for (const k of optionOrder) {
      const v = pt[k]
      if (v < min) min = v
      if (v > max) max = v
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { domain: [0, 100000] as [number, number], ticks: PREFERRED_TICKS }
  }
  const fitsPreferred = min >= 14000 && max <= 108000
  if (fitsPreferred) {
    const low = min < 20000 ? Math.floor(min / 10000) * 10000 : 20000
    const high = max > 100000 ? Math.ceil(max / 10000) * 10000 : 100000
    return {
      domain: [low, high] as [number, number],
      ticks: PREFERRED_TICKS.filter((t) => t >= low && t <= high),
    }
  }

  const span = Math.max(1000, max - min)
  const pad = span * 0.1
  const rawMin = min - pad
  const rawMax = max + pad
  const approxStep = (rawMax - rawMin) / 4
  const mag = Math.pow(10, Math.floor(Math.log10(approxStep)))
  const norm = approxStep / mag
  const step = norm <= 1 ? mag : norm <= 2 ? 2 * mag : norm <= 2.5 ? 2.5 * mag : norm <= 5 ? 5 * mag : 10 * mag
  const dMin = Math.floor(rawMin / step) * step
  const dMax = Math.ceil(rawMax / step) * step
  const ticks: number[] = []
  for (let v = dMin; v <= dMax + step * 0.01; v += step) {
    ticks.push(Math.round(v))
  }
  return { domain: [dMin, dMax] as [number, number], ticks }
}

function ChartAnnotations({
  endPoint,
  best,
  available,
  crossoverPoint,
  currentHour,
  bands,
  compact,
}: {
  endPoint: ChartPoint
  best: Option
  available: boolean
  crossoverPoint: { hour: number; netInr: number } | null
  currentHour: number
  bands: OptimalBand[]
  compact: boolean
}) {
  const plotArea = usePlotArea()
  const xScale = useXAxisScale()
  const yScale = useYAxisScale()

  if (!plotArea || !xScale || !yScale) return null

  const endX = xScale(48)
  const currentX = xScale(currentHour)
  if (endX === undefined || currentX === undefined) return null

  const plotTop = plotArea.y
  const plotBottom = plotArea.y + plotArea.height

  // Deterministic vertical relaxation for collision-free direct end-of-line labels
  const minGap = compact ? 15 : 19
  const raw = optionOrder
    .map((option) => {
      const anchorY = yScale(endPoint[option]) ?? plotTop
      return {
        option,
        val: endPoint[option],
        anchorY,
        labelY: anchorY,
      }
    })
    .sort((a, b) => a.anchorY - b.anchorY)

  for (let i = 1; i < raw.length; i++) {
    if (raw[i].labelY - raw[i - 1].labelY < minGap) {
      raw[i].labelY = raw[i - 1].labelY + minGap
    }
  }
  const overflow = raw[raw.length - 1].labelY - (plotBottom - 4)
  if (overflow > 0) {
    for (let i = raw.length - 1; i >= 0; i--) {
      raw[i].labelY -= overflow
      if (i > 0 && raw[i].labelY - raw[i - 1].labelY < minGap) {
        raw[i - 1].labelY = raw[i].labelY - minGap
      }
    }
  }
  const topUnderflow = plotTop + 8 - raw[0].labelY
  if (topUnderflow > 0) {
    for (let i = 0; i < raw.length; i++) {
      raw[i].labelY += topUnderflow
      if (i > 0 && raw[i].labelY - raw[i - 1].labelY < minGap) {
        raw[i].labelY = raw[i - 1].labelY + minGap
      }
    }
  }

  const crossX = crossoverPoint ? xScale(crossoverPoint.hour) : undefined
  const crossY = crossoverPoint ? yScale(crossoverPoint.netInr) : undefined
  const capLabel = formatHours(currentHour)
  const capWidth = Math.max(32, capLabel.length * 7 + 14)

  return (
    <g className="fr-chart-annotations" pointerEvents="none">
      {/* Subtle optimal-option interval labels along top edge of plot */}
      {bands.map((band) => {
        const bx1 = xScale(band.start)
        const bx2 = xScale(band.end)
        if (bx1 === undefined || bx2 === undefined || bx2 - bx1 < 44) return null
        return (
          <text
            key={`${band.option}-${band.start}`}
            x={(bx1 + bx2) / 2}
            y={plotTop + 14}
            textAnchor="middle"
            className="fr-band-label"
            fill={band.option === best ? '#0f766e' : '#64748b'}
          >
            {shortNames[band.option].toUpperCase()}
          </text>
        )
      })}

      {/* Breakeven crossover intersection dot */}
      {crossX !== undefined && crossY !== undefined && (
        <g>
          <circle
            cx={crossX}
            cy={crossY}
            r={5.5}
            fill="#eef1f5"
            stroke="#111315"
            strokeWidth={1.8}
          />
          <circle cx={crossX} cy={crossY} r={2} fill="#111315" />
        </g>
      )}

      {/* Current delay pill cap above vertical line */}
      <g transform={`translate(${currentX}, ${plotTop - 21})`}>
        <rect
          x={-capWidth / 2}
          y={0}
          width={capWidth}
          height={17}
          rx={3}
          fill="#111315"
        />
        <text x={0} y={12} textAnchor="middle" fill="#ffffff" className="fr-current-cap">
          {capLabel}
        </text>
      </g>

      {/* Direct end-of-line labels with hairline leader ticks */}
      {raw.map((item) => {
        const isBest = item.option === best
        const isFull = item.option === 'reefer' && !available
        const strokeColor = isBest ? '#0f766e' : isFull ? '#94a3b8' : inactiveStroke[item.option]
        const textColor = isBest ? '#0f766e' : isFull ? '#94a3b8' : '#334155'
        const leaderNeeded = Math.abs(item.labelY - item.anchorY) > 1.5
        return (
          <g key={item.option}>
            {leaderNeeded ? (
              <path
                d={`M${endX + 2},${item.anchorY} L${endX + 9},${item.labelY} L${endX + 13},${item.labelY}`}
                fill="none"
                stroke={strokeColor}
                strokeWidth={0.9}
                opacity={0.55}
              />
            ) : (
              <line
                x1={endX + 2}
                y1={item.anchorY}
                x2={endX + 11}
                y2={item.labelY}
                stroke={strokeColor}
                strokeWidth={0.9}
                opacity={0.55}
              />
            )}
            <circle cx={endX} cy={item.anchorY} r={isBest ? 3.2 : 2.3} fill={strokeColor} />
            <text
              x={endX + 16}
              y={item.labelY + 3.5}
              fill={textColor}
              className={isBest ? 'fr-end-label fr-end-label-best' : 'fr-end-label'}
            >
              {shortNames[item.option]}
              {isFull && !compact ? ' · full' : ''}
            </text>
            {!compact && (
              <text
                x={endX + 124}
                y={item.labelY + 3.5}
                textAnchor="end"
                fill={isBest ? '#0f766e' : isFull ? '#94a3b8' : '#525866'}
                className="fr-end-value"
              >
                {shortMoney(item.val)}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}

function CustomTooltip({
  active,
  payload,
  label,
  available,
}: {
  active?: boolean
  payload?: Array<{ dataKey: string; value: number }>
  label?: number
  available: boolean
}) {
  if (!active || !payload?.length || label === undefined) return null
  const waitEntry = payload.find((p) => p.dataKey === 'wait')
  const waitVal = waitEntry?.value ?? 0
  const sorted = [...payload].sort((a, b) => {
    const aAvail = a.dataKey !== 'reefer' || available
    const bAvail = b.dataKey !== 'reefer' || available
    return Number(bAvail) - Number(aAvail) || b.value - a.value
  })
  return (
    <div className="fr-chart-tooltip">
      <div className="fr-tooltip-head">
        <span>Delay</span>
        <span className="fr-mono">{formatHours(label)}</span>
      </div>
      {sorted.map((entry, idx) => {
        const key = entry.dataKey as Option
        const isFull = key === 'reefer' && !available
        const diff = entry.value - waitVal
        const isTop = idx === 0 && !isFull
        return (
          <div key={key} className={`fr-tooltip-row ${isTop ? 'is-top' : ''} ${isFull ? 'is-full' : ''}`}>
            <span className="fr-tooltip-name">
              <span className="fr-tooltip-dot" style={{ background: isTop ? '#0f766e' : inactiveStroke[key] }} />
              {names[key]}
              {isFull ? ' · Full' : ''}
            </span>
            <span className="fr-mono fr-tooltip-val">{money(entry.value)}</span>
            <span className="fr-mono fr-tooltip-diff">
              {key === 'wait' ? '—' : `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${money(Math.abs(diff))}`}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export const BreakevenChart = React.memo(function BreakevenChart({
  lot,
  available,
  h,
  minutes,
  best,
}: {
  lot: Run['shipments'][number]
  available: boolean
  h: number
  minutes: number | null
  best: Option
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 600
      setCompact(w < 460)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { data, bands, yScale, crossoverPoint } = useMemo(() => {
    const pts: ChartPoint[] = []
    for (let hour = 0; hour <= 48; hour++) {
      const scored = scoreShipment(lot, hour, available)
      const map: Record<Option, number> = { wait: 0, reefer: 0, storage: 0, mandi: 0 }
      for (const q of scored.ranked) map[q.option] = q.netInr
      pts.push({ hour, ...map })
    }

    const computedBands: OptimalBand[] = []
    const step = 0.5
    for (let t = 0; t < 48; t += step) {
      const sample = scoreShipment(lot, t + step / 2, available).recommended
      const last = computedBands[computedBands.length - 1]
      if (last && last.option === sample) {
        last.end = t + step
      } else {
        computedBands.push({ option: sample, start: t, end: t + step })
      }
    }

    let cross: { hour: number; netInr: number } | null = null
    if (minutes !== null) {
      const hour = minutes / 60
      const scored = scoreShipment(lot, hour, available)
      const waitNet = scored.ranked.find((q) => q.option === 'wait')!.netInr
      cross = { hour, netInr: waitNet }
    }

    return {
      data: pts,
      bands: computedBands,
      yScale: computeYScale(pts),
      crossoverPoint: cross,
    }
  }, [lot.id, lot.kg, lot.quality, lot.delhiPerKg, lot.mumbaiPerKg, lot.punePerKg, available, minutes])

  const endPoint = data[data.length - 1]

  return (
    <div
      ref={wrapRef}
      className="fr-chart-canvas"
      role="img"
      aria-label={`Net recovery chart from 0 to 48 hours for ${lot.id}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 26, right: compact ? 64 : 132, bottom: 4, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke="rgba(15, 23, 42, 0.08)" strokeDasharray="3 4" />

          {bands.map((band) => (
            <ReferenceArea
              key={`${band.option}-${band.start}`}
              x1={band.start}
              x2={band.end}
              fill={bandFill[band.option]}
              fillOpacity={1}
              ifOverflow="extendDomain"
              stroke="none"
            />
          ))}

          <XAxis
            type="number"
            dataKey="hour"
            domain={[0, 48]}
            ticks={compact ? [0, 12, 24, 36, 48] : X_TICKS}
            tickFormatter={(n) => `${n}h`}
            tick={{ fontSize: 11, fill: '#525866', fontFamily: 'var(--font-mono)' }}
            axisLine={{ stroke: 'rgba(15, 23, 42, 0.16)' }}
            tickLine={false}
          />
          <YAxis
            width={48}
            domain={yScale.domain}
            ticks={yScale.ticks}
            tickFormatter={(n) => shortMoney(Number(n))}
            tick={{ fontSize: 11, fill: '#525866', fontFamily: 'var(--font-mono)' }}
            axisLine={false}
            tickLine={false}
          />

          <Tooltip
            content={<CustomTooltip available={available} />}
            cursor={{ stroke: 'rgba(15, 23, 42, 0.22)', strokeWidth: 1, strokeDasharray: '3 3' }}
          />

          {minutes !== null && (
            <ReferenceLine
              x={minutes / 60}
              stroke="#525866"
              strokeWidth={1.1}
              strokeDasharray="4 3"
            />
          )}

          <ReferenceLine x={h} stroke="#111315" strokeWidth={1.6} />

          {optionOrder.map((k) => {
            const isBest = k === best
            const isFull = k === 'reefer' && !available
            return (
              <Line
                key={k}
                type="monotone"
                dataKey={k}
                name={names[k]}
                stroke={isBest ? '#0f766e' : inactiveStroke[k]}
                strokeOpacity={isFull ? 0.42 : isBest ? 1 : 0.78}
                strokeWidth={isBest ? 2.6 : 1.5}
                strokeDasharray={isBest ? undefined : inactiveDash[k]}
                dot={false}
                activeDot={{
                  r: isBest ? 4.5 : 3.5,
                  fill: isBest ? '#0f766e' : '#111315',
                  stroke: '#ffffff',
                  strokeWidth: 1.5,
                }}
                isAnimationActive={false}
              />
            )
          })}

          <ChartAnnotations
            endPoint={endPoint}
            best={best}
            available={available}
            crossoverPoint={crossoverPoint}
            currentHour={h}
            bands={bands}
            compact={compact}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
})
