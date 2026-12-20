import { useState } from 'react'
import { SlidersHorizontal, RotateCcw, ArrowRight } from 'lucide-react'
import type { Option } from '../src/scoring.ts'
import type { Run } from '../shared/contracts.ts'
import { money, delta, shortNames, formatHours } from './format'

type SensitivityPreset =
  | 'baseline'
  | 'offer_minus15'
  | 'offer_180'
  | 'truck_plus30'
  | 'decay_double'
  | 'wait_chilled'
  | 'sold_out'

const PRESETS: Array<{ id: SensitivityPreset; label: string }> = [
  { id: 'baseline', label: 'Baseline' },
  { id: 'offer_minus15', label: 'Offer −15%' },
  { id: 'offer_180', label: 'Offer ₹180/kg' },
  { id: 'truck_plus30', label: 'Truck cost +30%' },
  { id: 'decay_double', label: 'Decay ×2' },
  { id: 'wait_chilled', label: 'Wait at 4°C' },
  { id: 'sold_out', label: 'Sold out' },
]

const ROUTE_LABELS: Record<Option, string> = {
  wait: 'Wait for Delhi',
  reefer: 'Refrigerated truck to Mumbai',
  storage: 'Cold storage in Pune',
  mandi: 'Sell at Pune mandi',
}

type Lot = Run['shipments'][number]

// Client-side sensitivity expression matching evidence/check.mjs and src/scoring.ts.
function evaluateSensitivity(
  lot: Lot,
  delay: number,
  slotAvailable: boolean,
  mumbaiPrice: number,
  truckFee: number,
  rateMultiplier: number,
  waitTemp: number,
) {
  const exposure = (hours: number, celsius: number) =>
    hours * 0.005 * 2 ** ((celsius - 4) / 10)
  const net = (price: number, loss: number, cost: number) =>
    Math.round(lot.kg * price * (lot.quality * Math.exp(-rateMultiplier * loss))) - Math.round(cost)

  const flight = exposure(5, 8)
  const values: Record<Option, number> = {
    wait: net(lot.delhiPerKg, exposure(delay, waitTemp) + flight, 4 * lot.kg),
    reefer: net(mumbaiPrice, exposure(6, 4), truckFee),
    storage: net(
      lot.delhiPerKg,
      exposure(delay, 4) + flight,
      2500 + (12 + 0.45 * delay) * lot.kg,
    ),
    mandi: net(lot.punePerKg, exposure(1, 22), 2 * lot.kg),
  }
  const order = (Object.keys(values) as Option[])
    .filter((k) => slotAvailable || k !== 'reefer')
    .sort((a, b) => values[b] - values[a])
  const best = order[0]
  const runnerUp = order[1]
  return {
    best,
    values,
    order,
    gainVsWait: values[best] - values.wait,
    lead: values[best] - values[runnerUp],
  }
}

function minWholeRupeeOffer(
  lot: Lot,
  delay: number,
  truckFee: number,
  rateMultiplier: number,
  waitTemp: number,
) {
  const sample = evaluateSensitivity(lot, delay, true, lot.mumbaiPerKg, truckFee, rateMultiplier, waitTemp)
  const alt = Math.max(sample.values.storage, sample.values.mandi, sample.values.wait)
  const factor = lot.kg * lot.quality * Math.exp(-0.03 * rateMultiplier)
  let minOffer = Math.max(0, Math.floor((alt + truckFee + 0.5) / factor))
  while (
    minOffer > 0 &&
    evaluateSensitivity(lot, delay, true, minOffer - 1, truckFee, rateMultiplier, waitTemp).values.reefer > alt
  ) {
    minOffer--
  }
  while (
    evaluateSensitivity(lot, delay, true, minOffer, truckFee, rateMultiplier, waitTemp).values.reefer <= alt
  ) {
    minOffer++
  }
  return minOffer
}

const fmtPrice = (v: number) =>
  '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: Number.isInteger(v) ? 0 : 2 })

export function WhatIfSection({
  run,
  activeLotId,
}: {
  run: Run
  activeLotId: string
}) {
  const initialLot = run.shipments.find((s) => s.id === activeLotId) ?? run.shipments[0]
  const baseFee = (lot: Lot) => 3000 + 9 * lot.kg

  const [lotId, setLotId] = useState(initialLot.id)
  const [preset, setPreset] = useState<SensitivityPreset | 'custom'>('baseline')
  const [delay, setDelay] = useState(12)
  const [mumbaiPrice, setMumbaiPrice] = useState(initialLot.mumbaiPerKg)
  const [truckFee, setTruckFee] = useState(baseFee(initialLot))
  const [rateMultiplier, setRateMultiplier] = useState(1)
  const [waitTemp, setWaitTemp] = useState(26)
  const [slotAvailable, setSlotAvailable] = useState(true)

  const lot = run.shipments.find((s) => s.id === lotId) ?? run.shipments[0]
  const defaultFee = baseFee(lot)

  function applyPreset(next: SensitivityPreset, targetLot: Lot = lot) {
    const fee = baseFee(targetLot)
    const p = targetLot.mumbaiPerKg
    setPreset(next)
    setDelay(12)
    setMumbaiPrice(next === 'offer_minus15' ? Number((p * 0.85).toFixed(2)) : next === 'offer_180' ? 180 : p)
    setTruckFee(next === 'truck_plus30' ? Math.round(fee * 1.3) : fee)
    setRateMultiplier(next === 'decay_double' ? 2 : 1)
    setWaitTemp(next === 'wait_chilled' ? 4 : 26)
    setSlotAvailable(next !== 'sold_out')
  }

  function handleLotChange(nextId: string) {
    const target = run.shipments.find((s) => s.id === nextId) ?? run.shipments[0]
    setLotId(target.id)
    applyPreset('baseline', target)
  }

  function syncToCurrentRun() {
    const target = run.shipments.find((s) => s.id === activeLotId) ?? run.shipments[0]
    setLotId(target.id)
    setPreset('custom')
    setDelay(run.delayHours)
    setMumbaiPrice(target.mumbaiPerKg)
    setTruckFee(baseFee(target))
    setRateMultiplier(1)
    setWaitTemp(26)
    setSlotAvailable(run.slot.remaining > 0)
  }

  const result = evaluateSensitivity(
    lot,
    delay,
    slotAvailable,
    mumbaiPrice,
    truckFee,
    rateMultiplier,
    waitTemp,
  )
  const threshold = minWholeRupeeOffer(lot, delay, truckFee, rateMultiplier, waitTemp)
  const maxBar = Math.max(1, ...result.order.map((k) => Math.max(0, result.values[k])))

  // Compare strictly against the persisted run's saved recommendation for this lot
  const savedLot = run.shipments.find((s) => s.id === lot.id)!
  const savedBest = savedLot.advice.recommended
  const savedSlotAvailable = run.slot.remaining > 0
  const differsFromSaved =
    delay !== run.delayHours ||
    mumbaiPrice !== lot.mumbaiPerKg ||
    truckFee !== defaultFee ||
    rateMultiplier !== 1 ||
    waitTemp !== 26 ||
    slotAvailable !== savedSlotAvailable
  const recommendationFlipped = result.best !== savedBest

  return (
    <section
      id="what-if"
      className="fr-whatif-shell"
      aria-labelledby="whatif-heading"
    >
      <div className="fr-surface fr-whatif">
        <div className="fr-whatif-top">
          <div>
            <div className="fr-whatif-badges">
              <span className="fr-eyebrow">
                <SlidersHorizontal className="fr-ico-xs" />
                What if? · Sensitivity calculator
              </span>
              <span className="fr-whatif-local fr-mono">
                HYPOTHETICAL · CLIENT-SIDE ONLY · NO API WRITES
              </span>
            </div>
            <h2 id="whatif-heading" className="fr-whatif-title">
              How much can one assumption move before the decision flips?
            </h2>
            <p className="fr-whatif-sub">
              Presets reset all other assumptions to 12 hours for {lot.id}. Combine sliders freely to
              test custom scenarios without changing your saved simulation or reservations.
            </p>
          </div>

          <button
            type="button"
            className="fr-btn fr-btn-ghost fr-whatif-sync"
            onClick={syncToCurrentRun}
            title="Copy lot, delay, and slot availability from the active saved run"
          >
            <RotateCcw className="fr-ico-xs" />
            <span>Match saved run ({formatHours(run.delayHours)})</span>
          </button>
        </div>

        <div className="fr-whatif-presets" role="group" aria-label="Sensitivity presets">
          {PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={preset === item.id}
              className={`fr-preset-btn ${preset === item.id ? 'is-active' : ''}`}
              onClick={() => applyPreset(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="fr-whatif-grid">
          {/* Controls column */}
          <div className="fr-whatif-controls">
            <div className="fr-wf-field fr-wf-select-row">
              <label htmlFor="whatif-lot" className="fr-wf-label">
                Shipment
              </label>
              <select
                id="whatif-lot"
                className="fr-wf-select fr-mono"
                value={lot.id}
                onChange={(e) => handleLotChange(e.target.value)}
              >
                {run.shipments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.kg} kg
                  </option>
                ))}
              </select>
            </div>

            <div className="fr-wf-field">
              <div className="fr-wf-label-row">
                <label htmlFor="whatif-delay" className="fr-wf-label">
                  Delay
                </label>
                <output htmlFor="whatif-delay" className="fr-mono fr-wf-out">
                  {delay} h
                </output>
              </div>
              <input
                id="whatif-delay"
                className="fr-slider"
                type="range"
                min={0}
                max={48}
                step={1}
                value={delay}
                onChange={(e) => {
                  setDelay(+e.target.value)
                  setPreset('custom')
                }}
              />
            </div>

            <div className="fr-wf-field">
              <div className="fr-wf-label-row">
                <label htmlFor="whatif-price" className="fr-wf-label">
                  Mumbai offer
                </label>
                <output htmlFor="whatif-price" className="fr-mono fr-wf-out">
                  {fmtPrice(mumbaiPrice)}/kg
                </output>
              </div>
              <input
                id="whatif-price"
                className="fr-slider"
                type="range"
                min={100}
                max={250}
                step={0.05}
                value={mumbaiPrice}
                onChange={(e) => {
                  setMumbaiPrice(+e.target.value)
                  setPreset('custom')
                }}
              />
            </div>

            <div className="fr-wf-field">
              <div className="fr-wf-label-row">
                <label htmlFor="whatif-fee" className="fr-wf-label">
                  Truck cost
                </label>
                <output htmlFor="whatif-fee" className="fr-mono fr-wf-out">
                  {money(truckFee)}
                </output>
              </div>
              <input
                id="whatif-fee"
                className="fr-slider"
                type="range"
                min={0}
                max={18000}
                step={1}
                value={truckFee}
                onChange={(e) => {
                  setTruckFee(+e.target.value)
                  setPreset('custom')
                }}
              />
            </div>

            <div className="fr-wf-field">
              <div className="fr-wf-label-row">
                <label htmlFor="whatif-rate" className="fr-wf-label">
                  Decay multiplier
                </label>
                <output htmlFor="whatif-rate" className="fr-mono fr-wf-out">
                  {rateMultiplier.toFixed(1)}×
                </output>
              </div>
              <input
                id="whatif-rate"
                className="fr-slider"
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={rateMultiplier}
                onChange={(e) => {
                  setRateMultiplier(+e.target.value)
                  setPreset('custom')
                }}
              />
            </div>

            <div className="fr-wf-field">
              <div className="fr-wf-label-row">
                <label htmlFor="whatif-temp" className="fr-wf-label">
                  Waiting temperature
                </label>
                <output htmlFor="whatif-temp" className="fr-mono fr-wf-out">
                  {waitTemp}°C
                </output>
              </div>
              <input
                id="whatif-temp"
                className="fr-slider"
                type="range"
                min={0}
                max={40}
                step={1}
                value={waitTemp}
                onChange={(e) => {
                  setWaitTemp(+e.target.value)
                  setPreset('custom')
                }}
              />
            </div>

            <label className="fr-wf-check" htmlFor="whatif-slot">
              <input
                id="whatif-slot"
                type="checkbox"
                checked={slotAvailable}
                onChange={(e) => {
                  setSlotAvailable(e.target.checked)
                  setPreset('custom')
                }}
              />
              <span>Truck slot available</span>
            </label>
          </div>

          {/* Results column */}
          <div className="fr-whatif-results" aria-live="polite">
            <div className="fr-wf-res-meta">
              <span className="fr-eyebrow">
                <span className="fr-mono">{lot.id}</span> · {delay}h delay ·{' '}
                {result.lead > 0 ? 'Best hypothetical estimate' : 'Tied estimates'}
              </span>
              {differsFromSaved && recommendationFlipped && (
                <span className="fr-wf-flip-tag fr-mono">
                  Saved run ({formatHours(run.delayHours)}): {shortNames[savedBest]}{' '}
                  <ArrowRight className="fr-ico-xs" aria-label="to" />{' '}
                  {shortNames[result.best]}
                </span>
              )}
            </div>

            <div className="fr-wf-res-head">
              <h3 className="fr-wf-best">{ROUTE_LABELS[result.best]}</h3>
              <div className="fr-wf-best-val fr-mono">{money(result.values[result.best])}</div>
            </div>
            <p className="fr-wf-res-sub">
              {result.gainVsWait > 0 ? (
                <>
                  <span className="fr-mono">{delta(result.gainVsWait)}</span> vs waiting
                </>
              ) : (
                'Waiting matches or beats the alternatives'
              )}
              {' · '}Lead over second place:{' '}
              <span className="fr-mono">{money(result.lead)}</span>
            </p>

            <div className="fr-wf-bars">
              {result.order.map((key) => {
                const value = result.values[key]
                const isBest = value === result.values[result.best]
                const widthPct = Math.max(0, Math.min(100, (Math.max(0, value) / maxBar) * 100))
                return (
                  <div key={key} className={`fr-wf-bar-row ${isBest ? 'is-best' : ''}`}>
                    <div className="fr-wf-bar-label">
                      <span>{ROUTE_LABELS[key]}</span>
                      <span className="fr-mono">{money(value)}</span>
                    </div>
                    <div className="fr-wf-bar-track">
                      <div className="fr-wf-bar-fill" style={{ width: `${widthPct}%` }} />
                    </div>
                  </div>
                )
              })}
              {!slotAvailable && (
                <div className="fr-wf-excluded">
                  Refrigerated truck excluded · no slot available (hypothetical value:{' '}
                  <span className="fr-mono">{money(result.values.reefer)}</span>)
                </div>
              )}
            </div>

            <div className="fr-wf-note">
              {slotAvailable ? (
                <>
                  At these settings, the truck needs a Mumbai offer of at least{' '}
                  <strong className="fr-mono">{money(threshold)}/kg</strong> to win outright at
                  whole-rupee prices.
                </>
              ) : (
                <>The remaining routes are ranked without the refrigerated truck slot.</>
              )}{' '}
              <span>
                Illustrative sensitivity only. Decay multiplier scales every leg. Waiting
                temperature applies only during the airport delay and assumes no extra cooling fee.
                Changes here never write to AWS or alter your active simulation.
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
