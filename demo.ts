import { shipments } from './src/shipments.ts'
import { scoreShipment } from './src/scoring.ts'

const delay = Number(process.argv[2] ?? 12)
const reeferAvailable = !process.argv.includes('--sold-out')
const results = shipments.map(s => scoreShipment(s, delay, reeferAvailable))
console.log('SIMULATED | Pune strawberries | Delhi delay (h)', delay)
console.table(results.map(({shipmentId, recommended, ranked, gainVsWaitInr, breakevenMinutes}) =>
  ({shipmentId, recommended, netInr: ranked[0].netInr, gainVsWaitInr, breakevenMinutes})))
console.log('SIMULATED | PNQ-01 options')
console.table(results[0].ranked.map(({option, quality, grossInr, costInr, netInr, available}) =>
  ({ option, qualityPct: (quality * 100).toFixed(1), grossInr, costInr, netInr, available })))
