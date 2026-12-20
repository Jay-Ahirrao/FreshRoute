import type { Shipment } from './scoring.ts'

// SIMULATED strawberry lots at Pune airport. Prices are INR per kg.
export const shipments = [
  { id: 'PNQ-01', kg: 500, quality: 0.98, delhiPerKg: 200, mumbaiPerKg: 188, punePerKg: 140 },
  { id: 'PNQ-02', kg: 440, quality: 0.96, delhiPerKg: 205, mumbaiPerKg: 190, punePerKg: 144 },
  { id: 'PNQ-03', kg: 620, quality: 0.99, delhiPerKg: 230, mumbaiPerKg: 165, punePerKg: 130 },
  { id: 'PNQ-04', kg: 120, quality: 0.85, delhiPerKg: 180, mumbaiPerKg: 155, punePerKg: 151 },
  { id: 'PNQ-05', kg: 350, quality: 0.93, delhiPerKg: 210, mumbaiPerKg: 179, punePerKg: 155 },
  { id: 'PNQ-06', kg: 275, quality: 0.91, delhiPerKg: 190, mumbaiPerKg: 164, punePerKg: 148 }
] as const satisfies readonly Shipment[]
