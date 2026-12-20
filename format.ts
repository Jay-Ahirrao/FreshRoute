import type { Option } from '../src/scoring.ts'

export const names: Record<Option, string> = {
  wait: 'Wait for flight',
  reefer: 'Reefer truck',
  storage: 'Cold storage',
  mandi: 'Local mandi',
}

export const shortNames: Record<Option, string> = {
  wait: 'Wait',
  reefer: 'Reefer',
  storage: 'Storage',
  mandi: 'Mandi',
}

export const decisionHeadlines: Record<Option, string> = {
  wait: 'Wait for the Delhi flight.',
  reefer: 'Divert to Mumbai.',
  storage: 'Move into cold storage.',
  mandi: 'Sell at the Pune mandi.',
}

export const optionOrder: Option[] = ['wait', 'reefer', 'storage', 'mandi']

export const money = (v: number) =>
  Math.round(v).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  })

export const shortMoney = (v: number) => {
  const abs = Math.abs(v)
  const sign = v < 0 ? '−' : ''
  if (abs >= 1000) {
    const k = abs / 1000
    const formatted = Number.isInteger(k) || k >= 100 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')
    return `${sign}₹${formatted}k`
  }
  return `${sign}₹${Math.round(abs)}`
}

export const delta = (v: number) => {
  const rounded = Math.round(v)
  if (rounded > 0) return '+' + money(rounded)
  if (rounded < 0) return '−' + money(Math.abs(rounded))
  return money(0)
}

export const pct = (q: number) => (q * 100).toFixed(1) + '%'

export const formatCutoff = (minutes: number | null) => {
  if (minutes === null) return 'None in 48h'
  if (minutes === 0) return 'Immediate'
  const hrs = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (hrs === 0) return `${mins}m`
  if (mins === 0) return `${hrs}h`
  return `${hrs}h ${mins}m`
}

export const formatHours = (h: number) => (Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`)

export const formatIstTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
