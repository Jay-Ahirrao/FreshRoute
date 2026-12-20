# FreshRoute | How much can the Mumbai offer fall?

**SIMULATED** · PNQ-01 · 500 kg of strawberries · 12-hour delay

At ₹188/kg in Mumbai, the refrigerated truck leads cold storage by ₹3,799. At ₹180/kg, storage leads by just ₹5. A dispatcher should reconfirm the buyer's offer and truck quote before acting on a margin that small.

Open [sensitivity.html](sensitivity.html) locally in a browser. It runs offline. The presets reset all other parameters for the selected lot. The controls can combine changes. This companion does not write to the deployed reservation system.

## What changes the decision?

| Single change from baseline | Best option | Estimated net | Lead over second place |
|---|---|---:|---:|
| None | Truck | ₹81,897 | ₹3,799 |
| Mumbai price falls 15% to ₹159.80/kg | Storage | ₹78,098 | ₹8,125 |
| Truck fee rises 30% to ₹9,750 | Truck | ₹79,647 | ₹1,549 |
| All decay rates halve | Truck | ₹83,249 | ₹901 |
| All decay rates double | Truck | ₹79,255 | ₹9,086 |
| Waiting temperature falls from 26°C to 4°C, no additional fee | Wait | ₹87,298 | ₹5,401 |
| Truck unavailable | Storage | ₹78,098 | ₹8,125 |

The gain versus waiting at baseline is ₹11,924. The margin over storage is the relevant figure when negotiating the truck fee. A ₹3,799 surcharge ties storage at ₹78,098. Another rupee puts storage ahead. The first whole-rupee Mumbai price where the truck wins outright is ₹181/kg. These thresholds assume all other inputs remain fixed.

The 4°C waiting case asks what happens if the airport already provides chilled holding at no extra charge. Its cost and availability need verification. Across 294 combinations with a truck available, this change alone changed 190 recommendations. A 15% price cut changed 76, a 30% truck fee increase changed 38 and doubling decay changed 53. Counts depend on the selected perturbations and grid. They are not probabilities or an ordering of real-world risks.

## Reproduce the checks

From the repository root with Node 24, run the following commands. The analysis uses only Node built-ins and the two existing source files.

```sh
npm test
node evidence/check.mjs
```

The script regenerates [results.csv](results.csv), [checks.json](checks.json) and the HTML using [view.template](view.template). Check the source hashes against the intended submission before citing the results. The bundled run used a local copy of the scoring module. Recheck the figures here manually if parameters change.

- 6 lots × 49 hourly delays from 0 to 48 × 2 availability states = 588 baseline comparisons. Each matched the source engine's four route amounts, best option and gain over waiting.
- Baseline plus seven one-at-a-time cases yields 4,704 rows. The independent formula shares assumptions with the source engine. Only baseline and the additional boundary checks are compared to that engine. An unavailable truck's hypothetical value remains in the CSV for comparison and is excluded from ranking.
- Additional assertions test PNQ-01 at 4h44, 4h45, 6h23 and 6h24 with capacity available. Waiting gives way to storage first, then storage gives way to the truck. Separate checks test ₹180 and ₹181/kg at 12h.

## Assumptions and evidence

The [engine](../src/scoring.ts) uses an illustrative quality fraction. Each leg adds exposure equal to hours × 0.005 × 2^((°C − 4)/10). Initial quality times exp(−total exposure) scales gross sale value. Gross revenue and cost are rounded separately before subtraction.

| Route | Assumed exposure | Cost in rupees for w kg and d hours of delay |
|---|---|---|
| Wait | d hours at 26°C then 5 hours at 8°C | 4w |
| Truck | 6 hours at 4°C | 3,000 + 9w |
| Storage | d hours at 4°C then 5 hours at 8°C | 2,500 + (12 + 0.45d)w |
| Local market | 1 hour at 22°C | 2w |

[UC Davis](https://postharvest.ucdavis.edu/produce-facts-sheets/strawberry) reports rising strawberry respiration with temperature. [Nunes et al.](https://www.sciencedirect.com/science/article/pii/092552149400048W) compared immediate cooling with a six-hour delay at 30°C and assessed quality after subsequent storage. These sources support modeling temperature and delay. Neither validates the chosen decay coefficients, the linear quality-to-price conversion, a specific Pune shipment, or a rupee benefit.

The model assumes a buyer for the full lot, immediate access to alternatives and known delay length. It omits uncertain departure times, rejection thresholds, handling delays and cancellation penalties. The slider compares scenarios before dispatch. It does not age a lot through hours already spent waiting. Estimates cannot establish food safety.

## What a field test should measure

Record dated buyer quotes, accepted kilograms, grade, fees, time-temperature readings and actual receipts for consenting shippers. Compare forecasts made before dispatch with realized net proceeds for the chosen route on held-out dates. Report absolute error in rupees per kg and signed bias. Compare matched split lots where possible before claiming that an alternative would have saved money. A receipt for only the chosen route cannot establish that counterfactual.

For a usability check, give a first-time dispatcher two tasks without coaching. Ask which route to take after 12 hours and what happened to the second lot when the truck sold out. Record completion time, errors and whether they distinguish a recommendation from a booking. No user-study results are claimed.

See [engineering decisions](engineering.md) for the allocation trade-off.
