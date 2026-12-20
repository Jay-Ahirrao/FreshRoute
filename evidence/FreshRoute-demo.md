# FreshRoute | Recording script

Target 2 minutes 25 seconds. Use the public Overview, Operations and Allocation Lab. Start on a fresh run at zero hours. Prepare the offline insert, the browser Network panel filtered to claim and the transaction code in separate tabs. Hide account details, secrets and headers.

## 0:00–0:18 · Overview

A shipper in Pune has five hundred kilos of strawberries bound for Delhi. Winter fog delays the flight. How long can they afford to wait? And what if the best alternative is a refrigerated truck that another shipper also needs?

## 0:18–0:48 · Operations

Select PNQ-01 and simulate Delhi fog. Point to the chart and ranked table.

With no delay, flying to Delhi gives the highest estimated return. Cold storage first overtakes waiting at four hours and forty-five minutes. Now the delay is twelve hours. Sending the fruit to Mumbai by refrigerated truck beats waiting by almost twelve thousand rupees. But look at the second choice. The truck beats storage by only thirty-eight hundred rupees.

## 0:48–1:10 · Insert FreshRoute-sensitivity.mp4

The clip is silent. Speak each line over its matching screen.

- 0–7 seconds. I built an offline sensitivity check. The Mumbai buyer is offering 188 rupees a kilo.
- 7–15 seconds. At 180, storage wins by just five rupees. I'd confirm both quotes before sending that truck.
- 15–22 seconds. If the airport already keeps the fruit cold for free, waiting wins instead.

## 1:10–1:48 · Allocation Lab

Return to the live 12-hour run. Click Run simultaneous claims. Point to the result, timing bars and event history. Either shipment can win.

Back in the original scenario, both shipments want the last truck. I'm sending both requests together. Here's the confirmed reservation. The other shipment gets a cold-storage recommendation. No second booking was made. These bars show round-trip times measured in the browser. The shipments are simulated, but both requests went to AWS. The first successful transaction gets the slot, so the system prevents double booking without guaranteeing the highest combined return.

## 1:48–2:10 · AWS proof

Show the Amplify address, the two Lambda Function URL requests and the actual DynamoDB transaction in backend/db.ts. Use the same run.

Amplify hosts the app. Lambda checks availability and uses a DynamoDB transaction to update inventory and record the claim together. If a response gets lost, retrying with the same request key returns the original result. When capacity runs out, Lambda ranks the remaining routes again.

## 2:10–2:25 · Close

Show evidence/checks.json and return to the overview.

The analysis matched the scoring engine in 588 simulated cases. That checks the calculations. Next I'd compare predictions with shipment temperatures, buyer quotes and actual sale receipts. FreshRoute shows a shipper which assumption could change the decision.

Before recording, rerun node evidence/check.mjs against the exact submission checkout. Use the 588 claim only if it passes. Keep the final YouTube upload under three minutes.
