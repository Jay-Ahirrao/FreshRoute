export interface Shipment {
  readonly id: string
  readonly kg: number
  readonly quality: number
  readonly delhiPerKg: number
  readonly mumbaiPerKg: number
  readonly punePerKg: number
}

export type Option = 'wait' | 'reefer' | 'storage' | 'mandi'
export interface Leg {
  hours: number
  celsius: number
}

// SIMULATED commercial quality index. The rate doubles per 10°C above 4°C.
export function remainingQuality(initial: number, legs: readonly Leg[]) {
  if (!Number.isFinite(initial) || initial < 0 || initial > 1) {
    throw new RangeError('Quality must be between 0 and 1')
  }
  let exposure = 0
  for (const { hours, celsius } of legs) {
    if (!Number.isFinite(hours) || hours < 0 || !Number.isFinite(celsius) ||
        celsius < 0 || celsius > 40) {
      throw new RangeError('Expected nonnegative hours and 0–40°C')
    }
    exposure += hours * 0.005 * 2 ** ((celsius - 4) / 10)
  }
  return initial * Math.exp(-exposure)
}

function checkInputs(s: Shipment, delay: number) {
  if (!Number.isFinite(delay) || delay < 0 || delay > 48) {
    throw new RangeError('Delay must be between 0 and 48 hours')
  }
  if (!s.id?.trim() || !Number.isFinite(s.kg) || s.kg <= 0 ||
      ![s.delhiPerKg, s.mumbaiPerKg, s.punePerKg].every(p => Number.isFinite(p) && p >= 0)) {
    throw new RangeError('Expected a shipment ID, positive weight and nonnegative prices')
  }
}

function quotes(s: Shipment, delay: number, reeferAvailable: boolean) {
  const flight = { hours: 5, celsius: 8 }
  function quote(option: Option, price: number, cost: number, legs: Leg[]) {
    const quality = remainingQuality(s.quality, legs)
    const grossInr = Math.round(s.kg * price * quality)
    const costInr = Math.round(cost)
    return { option, legs, quality, grossInr, costInr, netInr: grossInr - costInr,
      available: option !== 'reefer' || reeferAvailable }
  }
  return [
    quote('wait', s.delhiPerKg, 4 * s.kg, [{ hours: delay, celsius: 26 }, flight]),
    quote('reefer', s.mumbaiPerKg, 3000 + 9 * s.kg, [{ hours: 6, celsius: 4 }]),
    quote('storage', s.delhiPerKg, 2500 + (12 + delay * 0.45) * s.kg,
      [{ hours: delay, celsius: 4 }, flight]),
    quote('mandi', s.punePerKg, 2 * s.kg, [{ hours: 1, celsius: 22 }])
  ]
}

// First whole minute where a feasible diversion strictly beats waiting.
// Whole-rupee rounding and hourly storage fees make a simple scan reliable.
function firstCrossover(s: Shipment, reeferAvailable: boolean) {
  for (let minute = 0; minute <= 48 * 60; minute++) {
    const [wait, ...alternatives] = quotes(s, minute / 60, reeferAvailable)
    if (alternatives.some(a => a.available && a.netInr > wait.netInr)) return minute
  }
  return null
}

export function scoreShipment(s: Shipment, delayHours: number, reeferAvailable = true) {
  checkInputs(s, delayHours)
  const options = quotes(s, delayHours, reeferAvailable)
  const wait = options[0]
  const ranked = options.sort((a, b) =>
    Number(b.available) - Number(a.available) || b.netInr - a.netInr)
  const breakevenMinutes = firstCrossover(s, reeferAvailable)
  return {
    data: 'SIMULATED' as const,
    shipmentId: s.id,
    delayHours,
    ranked,
    recommended: ranked[0].option,
    gainVsWaitInr: ranked[0].netInr - wait.netInr,
    breakevenMinutes,
    breakevenHours: breakevenMinutes === null ? null : breakevenMinutes / 60
  }
}
