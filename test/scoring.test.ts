import { test } from 'node:test'
import assert from 'node:assert/strict'
import { remainingQuality, scoreShipment } from '../src/scoring.ts'
import { shipments } from '../src/shipments.ts'

const first = shipments[0]

test('multiple temperatures combine in the exponent', () => {
  const q = remainingQuality(0.9, [{ hours: 2, celsius: 4 }, { hours: 3, celsius: 14 }])
  assert.ok(Math.abs(q - 0.9 * Math.exp(-0.04)) < 1e-12)
})

test('12h fog ranks all options and accounts for freight', () => {
  const result = scoreShipment(first, 12)
  assert.deepEqual(result.ranked.map(x => [x.option, x.netInr]), [
    ['reefer', 81897], ['storage', 78098], ['wait', 69973], ['mandi', 66416]
  ])
  assert.equal(result.gainVsWaitInr, 11924)
  assert.equal(result.ranked[0].costInr, 7500)
})

test('first strictly better alternative at minute 285', () => {
  assert.equal(scoreShipment(first, 0).breakevenHours, 4.75)
  assert.equal(scoreShipment(first, 284 / 60).recommended, 'wait')
  assert.equal(scoreShipment(first, 285 / 60).recommended, 'storage')
})

test('two shippers want the reefer and independently fall back when sold out', () => {
  for (const s of shipments.slice(0, 2)) {
    assert.equal(scoreShipment(s, 12).recommended, 'reefer')
    const full = scoreShipment(s, 12, false)
    assert.equal(full.recommended, 'storage')
    assert.equal(full.ranked[3].available, false)
  }
})

test('immediate diversion and no crossover have distinct results', () => {
  assert.equal(scoreShipment({...first, punePerKg: 300}, 0).breakevenMinutes, 0)
  assert.equal(scoreShipment({...first, kg: 10, punePerKg: 0, mumbaiPerKg: 0}, 48).breakevenMinutes, null)
})

test('all seeds are deterministic for fractional and boundary delays', () => {
  for (const s of shipments) {
    for (const delay of [0, 0.5, 12, 48]) {
      const result = scoreShipment(s, delay)
      assert.deepEqual(result, scoreShipment(s, delay))
      assert.equal(result.data, 'SIMULATED')
      assert.ok(result.gainVsWaitInr >= 0)
      for (const row of result.ranked) assert.equal(row.grossInr - row.costInr, row.netInr)
    }
  }
})

test('rejects invalid shipment inputs and delays', () => {
  for (const hours of [-1, NaN, 49, Infinity]) assert.throws(() => scoreShipment(first, hours), RangeError)
  for (const patch of [{kg: 0}, {quality: 1.1}, {punePerKg: -1}, {delhiPerKg: NaN}]) {
    assert.throws(() => scoreShipment({...first, ...patch}, 2), RangeError)
  }
})
