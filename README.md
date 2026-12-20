# FreshRoute

[Live demo](https://redesign.d3r18phpxzhwb2.amplifyapp.com/#overview) · [API reference](API_CONTRACT.md) · [Scoring engine](src/scoring.ts) · [Sensitivity analysis](evidence/README.md) · [Engineering decisions](evidence/engineering.md) · [Concurrency test](scripts/live.ts)

When winter fog delays a Delhi flight, how long should a shipper in Pune wait before diverting a load of strawberries?

FreshRoute compares four options by the estimated value of the fruit after transport and storage costs. If two shippers request the last refrigerated truck slot, only one can reserve it. The other gets the best available alternative.

**The shipments and market conditions are simulated.** The demo runs on AWS and saves reservations in DynamoDB. No real truck is booked.

## When to divert

For a 500 kg shipment at Pune airport, waiting initially pays the most. After **4 hours 45 minutes**, cold storage first overtakes waiting. By 12 hours, a refrigerated truck to Mumbai offers the highest estimated return.

| Option at 12 hours | Estimated net recovery | Difference from waiting |
|---|---:|---:|
| **Refrigerated truck to Mumbai** | **₹81,897** | **+₹11,924** |
| Cold storage in Pune, then fly to Delhi | ₹78,098 | +₹8,125 |
| Wait for the Delhi flight | ₹69,973 | ₹0 |
| Sell at the local mandi | ₹66,416 | −₹3,557 |

Try [Operations](https://redesign.d3r18phpxzhwb2.amplifyapp.com/#operations) to explore how the recommendation changes with delay and test assumptions in the **What if?** calculator. In [Allocation Lab](https://redesign.d3r18phpxzhwb2.amplifyapp.com/#lab), run two simultaneous claims and compare the results. See the [sensitivity analysis](evidence/README.md) and [engineering decisions](evidence/engineering.md) for full checks and trade-offs.

<details>
<summary>How the estimates work</summary>

The model starts with a quality fraction for each [shipment](src/shipments.ts). Quality declines with time, and the assumed decay rate doubles for every 10°C rise in temperature.

```text
Hourly decay rate = 0.005 × 2^((temperature °C − 4) / 10)
Arrival quality   = initial quality × exp(−Σ(rate × hours per leg))
Net recovery      = round(kg × price per kg × arrival quality) − round(cost)
```

Here, `w` is weight in kilograms and `d` is the flight delay in hours.

| Option | Time and temperature | Cost (₹) |
|---|---|---:|
| Wait | d hours at 26°C, then 5 hours at 8°C | 4w |
| Truck | 6 hours at 4°C | 3,000 + 9w |
| Cold storage | d hours at 4°C, then 5 hours at 8°C | 2,500 + (12 + 0.45d)w |
| Local sale | 1 hour at 22°C | 2w |

Breakeven is the first minute within 48 hours when any available alternative beats waiting. The model assumes fixed prices and a buyer for the entire lot. Its estimates are illustrative and have not been validated against actual shipments or food safety outcomes.

</details>

## Architecture

AWS Amplify hosts the React and TypeScript app. The browser calls AWS Lambda through a Function URL. Lambda scores routes and stores each simulation’s inventory, claims and activity history in Amazon DynamoDB.

<p align="center">
  <a href="./freshroute%20architecture.webp">
    <img src="./freshroute%20architecture.webp" width="760" alt="FreshRoute architecture from Amplify and React through Lambda to the scoring engine, DynamoDB and CloudWatch">
  </a>
</p>

### One slot, one reservation

A [DynamoDB transaction](backend/db.ts) checks that the slot is available and the shipment is open. It reserves the slot and saves the claim, request receipt and audit event together. A retry with the same key and payload returns the saved result. Once capacity is exhausted, [Lambda](backend/claim.ts) recalculates the remaining options.

In a live test, **five concurrent requests produced one reservation and four fallback recommendations**. Ten retries with the same key returned the original claim.

## Run locally

Use Node.js 24 and npm from the repository root. The frontend connects to the public demo API by default.

```sh
npm ci
npm --prefix frontend ci
npm test
npm --prefix frontend run dev
```

Open the URL printed by Vite. To use your own API, copy [frontend/.env.example](frontend/.env.example) to `frontend/.env.local` and set `VITE_API_URL`.

## Sources and credits

The scenario combines two separate events — [winter fog at Delhi airport](https://sansad.in/getFile/loksabhaquestions/annex/187/AU4482_Qw1vG3.pdf?source=pqals) and [perishable cargo stranded during Pune’s IndiGo disruption](https://timesofindia.indiatimes.com/city/pune/from-mahabaleshwars-strawberries-to-mavals-roses-indigo-flight-chaos-leaves-produce-stuck-in-cargo-hold-at-pune-airport/articleshow/125821201.cms).

Built for AWS Winter Hacks with assistance from ChatGPT, OpenAI Codex, Claude and Google Antigravity. The strawberry illustration was AI-generated. The interface uses [Lucide icons](https://lucide.dev/license) and Inter, Newsreader and IBM Plex Mono under the SIL Open Font License.
