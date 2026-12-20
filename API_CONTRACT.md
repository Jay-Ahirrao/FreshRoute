# FreshRoute API

```dotenv
VITE_API_URL=https://von5jeeegfqxdel2wkkz7wref40vyjdm.lambda-url.ap-south-1.on.aws
```

Use VITE_API_URL without trailing slash. Import types from shared/contracts.ts.
JSON bodies and 200 responses unless indicated. All scenario inputs are SIMULATED.

- GET /health → Health
- POST /runs with {} → 201 Run
- GET /runs/{runId} → Run
- PATCH /runs/{runId}/delay with {"delayHours":12} → Run
- GET /advice?runId=UUID&shipmentId=PNQ-01 → Advice
- POST /claim with Idempotency-Key (UUID) and {"runId":"UUID","shipmentId":"PNQ-01","slotId":"REEFER01","expectedRevision":1} → ClaimResponse (200 RESERVED or 200 REROUTED)
- GET /runs/{runId}/events?limit=10 → EventsPage

Revision starts at 0. expectedRevision is optional. Only the saved delay applies.
Use crypto.randomUUID() per intent and reuse on retries. Errors use ApiError.

## Browser workflow

Send JSON with Content-Type application/json and no credentials. Function URL CORS must allow
origin *, methods GET, POST, PATCH and two separate headers content-type and idempotency-key.
Lambda handles OPTIONS. Use the same base URL for every route.

1. Create a run per visitor or reset. Keep its runId and expiresAt (Unix seconds). It lasts two hours.
2. Await the delay PATCH (finite 0–48, fractions allowed). Revision changes only when the delay changes.
   Use the returned shipments[].advice for independent estimates. Never sum them as confirmed revenue.
   For slider previews call scoreShipment from src/scoring.ts locally with the proposed delay and availability.
3. For the race use the same run at 12 h. Keep both request objects and keys for retries.

```ts
import type { Run, ClaimRequest, ClaimResponse, ApiError } from './shared/contracts'
const base = import.meta.env.VITE_API_URL
async function race(run: Run) {
  const intents = ['PNQ-01', 'PNQ-02'].map(shipmentId => ({
    key: crypto.randomUUID(),
    body: { runId: run.runId, shipmentId, slotId: 'REEFER01',
      expectedRevision: run.revision } satisfies ClaimRequest
  }))
  const results = await Promise.allSettled(intents.map(async ({key, body}) => {
    const res = await fetch(base + '/claim', {
      method: 'POST', body: JSON.stringify(body),
      headers: {'Content-Type': 'application/json', 'Idempotency-Key': key}
    })
    return { http: res.status, data: await res.json() as ClaimResponse | ApiError }
  }))
  return { intents, results }
}
```

Refresh GET /runs/{runId} after the race. The winner has a reservation. REROUTED leaves the lot open
and recommends an alternative without booking it. Example response if PNQ-01 loses at 12 h on revision 1

```json
{"status":"REROUTED","shipmentId":"PNQ-01","reason":"CAPACITY_EXHAUSTED","recommendedOption":"storage","remainingCapacity":0,"netInr":78098,"revision":1,"dataSource":"SIMULATED"}
```

Events are newest first. Pass limit (1–50, default 10) and URL-encode nextCursor as cursor for older events.
Keys are run-scoped. Repeat the exact original payload including revision after a timeout or 503.
A changed revision in the request is a different intent. Use a new key after refreshing stale state.

| HTTP | error.code |
|---|---|
| 400 | INVALID_INPUT |
| 404 | NOT_FOUND, SIMULATION_NOT_FOUND, SHIPMENT_NOT_FOUND |
| 409 | ALREADY_ALLOCATED, STALE_SIMULATION_REVISION, IDEMPOTENCY_KEY_REUSED |
| 410 | SIMULATION_EXPIRED |
| 503 | TRANSACTION_CONFLICT, SERVICE_UNAVAILABLE |
| 500 | INTERNAL_ERROR |

PowerShell smoke test

```powershell
$base = 'https://von5jeeegfqxdel2wkkz7wref40vyjdm.lambda-url.ap-south-1.on.aws'
curl.exe "$base/health"
curl.exe -H "Content-Type: application/json" -d '{}' "$base/runs"
```
