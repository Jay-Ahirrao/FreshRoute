import type { Run, Advice, EventsPage } from '../shared/contracts.ts'
export const base =
  import.meta.env?.VITE_API_URL?.replace(/\/$/, '') ||
  'https://von5jeeegfqxdel2wkkz7wref40vyjdm.lambda-url.ap-south-1.on.aws'
export class Failure extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export async function request<T>(
  path: string,
  method = 'GET',
  body?: object,
  key?: string,
  signal?: AbortSignal,
) {
  const data = body && JSON.stringify(body)
  for (let n = 0; ; n++) {
    try {
      const timeout = AbortSignal.timeout(11000)
      const res = await fetch(base + path, {
        method,
        body: data,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      })
      const value = await res.json()
      if (!res.ok) throw new Failure(res.status, value.error?.code || res.statusText)
      if (
        !value ||
        typeof value !== 'object' ||
        (path.startsWith('/runs') && !path.endsWith('events') && !value.shipments?.length) ||
        (path === '/claim' && !['RESERVED', 'REROUTED'].includes(value.status))
      )
        throw new Failure(res.status, 'Invalid response')
      return { value: value as T, status: res.status }
    } catch (e) {
      if (n || signal?.aborted || path === '/runs' || (e instanceof Failure && e.status < 500)) throw e
      await wait(500)
    }
  }
}
export async function read(id: string) {
  const path = '/runs/' + id
  const [state, history] = await Promise.all([
    request<Run>(path),
    request<EventsPage>(path + '/events').catch(() => null),
  ])
  return { ...state.value, events: history?.value.events ?? state.value.events }
}
export const advice = (id: string, s: string, signal?: AbortSignal) =>
  request<Advice>('/advice?runId=' + id + '&shipmentId=' + s, 'GET', undefined, undefined, signal)
export async function fresh() {
  const r = (await request<Run>('/runs', 'POST', {})).value
  sessionStorage.run = r.runId
  return r
}
let starting: Promise<Run> | undefined
export function start() {
  return (starting ??= (async () => {
    if (sessionStorage.run)
      try {
        return await read(sessionStorage.run)
      } catch (e) {
        if (!(e instanceof Failure && [404, 410].includes(e.status))) throw e
      }
    return read((await fresh()).runId)
  })().finally(() => {
    starting = undefined
  }))
}
