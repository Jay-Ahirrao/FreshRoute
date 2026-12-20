# FreshRoute — Winter disruption decision support for perishable logistics

**[Launch the live demo](https://redesign.d3r18phpxzhwb2.amplifyapp.com/#overview)** · [API contract](API_CONTRACT.md) · [Scoring engine](src/scoring.ts) · [Race test](scripts/live.ts)

When does waiting for a delayed flight cost more than diverting a strawberry shipment? FreshRoute compares four routes in rupees, then lets two shippers compete for the last refrigerated truck slot. The losing shipper gets the best remaining recommendation.

**The cargo, prices, delays, temperatures and capacity are simulated.** The browser sends real requests to AWS Lambda and DynamoDB. No external transport is booked. The model estimates commercial recovery, not food safety or realized savings.

## Two-minute walkthrough

| Time | What to do | What to look for |
| --- | --- | --- |
| 0:00–0:20 | Launch the simulation and select PNQ-01 in Operations. | The 500 kg lot initially favors waiting. |
| 0:20–0:50 | Choose **Simulate Delhi Fog Shutdown**. | At 12 hours, the Mumbai reefer returns ₹81,897 versus ₹69,973 for waiting. The estimated difference is ₹11,924. |
| 0:50–1:10 | Explore the delay chart, then return to 12h. | The first feasible diversion beats waiting at 4h 45m. The best alternative can change later. |
| 1:10–1:40 | Open **Allocation Lab** and choose **Run simultaneous claims**. | PNQ-01 and PNQ-02 request the same slot. One reserves it. The other gets a cold-storage recommendation. |
| 1:40–2:00 | Inspect request timing, activity history and **Technical details**. | Compare browser timings and claim identifiers. Replay creates a new run with fresh inventory. |

## Why this scenario

During the December 2025 IndiGo disruption, [reporting from Pune airport](https://timesofindia.indiatimes.com/city/pune/from-mahabaleshwars-strawberries-to-mavals-roses-indigo-flight-chaos-leaves-produce-stuck-in-cargo-hold-at-pune-airport/articleshow/125821201.cms) described stranded perishables and a drop in cargo volume from roughly 180–190 to 90 metric tonnes. Separately, [India’s Ministry of Civil Aviation](https://sansad.in/getFile/loksabhaquestions/annex/187/AU4482_Qw1vG3.pdf?source=pqals) reported 589 cancellations and 538 delays due to fog at Delhi IGI between 10 December 2025 and 10 February 2026. The simulated Pune–Delhi route draws on these two distinct events.

## Architecture

```mermaid
flowchart LR
  A[AWS Amplify Hosting] -->|Static assets| B[React browser app]
  B -->|HTTPS| U[Lambda Function URL]
  U --> L[Node.js 24 Lambda]
  L -->|Transactions and queries| D[(DynamoDB)]
  L --> C[CloudWatch Logs]
  B -. preview .-> S[Shared TypeScript scoring]
  L -. authoritative calculation .-> S
```

The [frontend](frontend/) keeps a run ID in session storage. The [stateless backend](backend/) reads the saved delay, shipment and inventory in Mumbai (`ap-south-1`). The on-demand table groups metadata, shipments, inventory, claims, request receipts and audit events under `PK = RUN#<uuid>`, with distinct sort keys. The application rejects expired runs after two hours. DynamoDB TTL removes their records asynchronously.

### Why one slot produces one reservation

1. The browser creates two UUID idempotency keys and dispatches both requests using `Promise.allSettled`. Each retry keeps its original key and payload.
2. [Claim logic](backend/claim.ts) checks the run-scoped receipt before mutable state. A matching retry returns the saved outcome even after a delay change. Reusing a key with a changed payload returns HTTP 409.
3. A [DynamoDB transaction](backend/db.ts) checks expiry, status and revision. It decrements positive inventory, marks an open shipment reserved, and writes the unique claim, receipt and audit event atomically.
4. Contention triggers bounded retries with jitter and a fresh read. Only confirmed zero capacity leads to rescoring without the truck. A separate conditional transaction records that recommendation and its event.

### Live verification

One recorded [live script](scripts/live.ts) run against the deployed API produced these client-side timings. They cover the network round trip and represent a small functional test.

| Scenario | Observed outcome | Median |
| --- | --- | ---: |
| Five concurrent claims for one slot | 1 reservation, 4 reroutes, 0 slots left | 370 ms |
| Ten same-key replays after a delay change | All returned the same claim | 315 ms |
| Same key, different payload | HTTP 409, no additional claim | 217 ms |
| Independent second simulation | Its own slot and distinct claim | 210 ms |

## Scoring model

For each leg of duration `tᵢ` hours at temperature `Tᵢ` °C, the illustrative decay rate doubles every 10°C.

```text
k(T) = 0.005 × 2^((T − 4) / 10)
Q = Q₀ × exp(−Σ k(Tᵢ) × tᵢ)
net INR = round(weight kg × destination price per kg × Q) − round(incremental cost)
```

For weight **w** in kg and delay **d** in hours, [six seeded lots](src/shipments.ts) have individual initial quality and destination prices.

| Route | Exposure | Cost in INR | PNQ-01 at 12h |
| --- | --- | --- | ---: |
| Wait for Delhi | d hours at 26°C, then 5 hours at 8°C | 4w | ₹69,973 |
| Reefer to Mumbai | 6 hours at 4°C | 3,000 + 9w | ₹81,897 |
| Pune cold storage | d hours at 4°C, then 5 hours at 8°C | 2,500 + (12 + 0.45d)w | ₹78,098 |
| Pune mandi | 1 hour at 22°C | 2w | ₹66,416 |

The engine ranks available options by net recovery. Breakeven is the first whole minute from 0 to 2,880 when an available alternative strictly beats waiting. Zero means immediate diversion and null means no crossover in 48 hours. Independent recommendations cannot be summed as if every lot had the same last slot.

## Run and verify locally

Use Node.js 24 and npm from the repository root.

```sh
npm ci
npm --prefix frontend ci
npm run typecheck
npm test
npm run build
npm --prefix frontend run typecheck
npm --prefix frontend run build
npm --prefix frontend run dev
```

Open the Vite URL printed in your terminal. The UI defaults to the public demo API. For a different endpoint, copy [frontend/.env.example](frontend/.env.example) to `frontend/.env.local`, change `VITE_API_URL` and restart Vite. Browser variables are public. No AWS credentials are needed for local tests or the UI.

Use `npm run demo -- 12` or `npm run demo -- 12 --sold-out` for offline scoring. The optional live test writes two expiring simulations. Set `API_URL` to a Mumbai Function URL you control and run `npm run test:live`.

## Deploy a separate instance

1. Use a clean checkout with the dependencies above, AWS SAM CLI and an authenticated AWS profile. Run `npm run build` to produce `dist/index.js`.
2. Run `sam deploy --template-file template.yaml --stack-name freshroute-demo --resolve-s3 --capabilities CAPABILITY_IAM --region ap-south-1`. The [template](template.yaml) supplies `TABLE_NAME`, Lambda permissions, TTL and seven-day log retention.
3. Set `VITE_API_URL` to the stack’s `ApiUrl` output without the trailing slash. Run `npm --prefix frontend run build`. Zip the **contents** of `frontend/dist` with `index.html` at the archive root and upload to Amplify Hosting using manual deployment.
4. Check `GET /health` and the browser flow above. To remove this separate stack, run `sam delete --stack-name freshroute-demo --region ap-south-1`. Remove its Amplify hosting separately. The live submission was deployed manually.

The demo URL is public and unauthenticated. Requests can incur AWS charges. CORS and budget alerts do not cap usage.

## Limitations and next steps

The model assumes fixed prices, full-lot buyers, one reefer slot and no sunk costs. Future work includes calibrating decay against measured cold-chain data, supporting multiple capacities and adding access controls and rate limits before operational use.

## Credits and AI disclosure

Built for AWS Winter Hacks by Jay Ahirrao. ChatGPT, OpenAI Codex, Claude and Google Antigravity assisted development. The strawberry-crate visual is an original AI-generated illustration.

The UI uses React, Vite, Tailwind CSS, [Recharts](https://recharts.org/), [Lucide icons](https://lucide.dev/license) and Fontsource distributions of Inter, Newsreader and IBM Plex Mono under the SIL Open Font License. The backend uses AWS SDK for JavaScript v3, Zod and esbuild. See the [root](package-lock.json) and [frontend](frontend/package-lock.json) lockfiles for dependency versions and license metadata.
