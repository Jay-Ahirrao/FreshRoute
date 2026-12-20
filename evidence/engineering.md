# Why the last slot can only be reserved once

The deployed design uses Amplify to serve React, a Lambda Function URL for the API and DynamoDB for run state. The scoring function is deterministic. The offline analysis has no AWS access. The design below summarizes the project's API and documented behavior. Run the repository's live integration tests separately to verify the deployed stack.

## Decisions and costs

| Decision | Reason | Trade-off |
|---|---|---|
| Pure scoring function | Repeat a calculation and inspect its inputs | Parameter errors produce repeatable errors |
| Single Lambda | Keep the deployment small and reuse scoring rules | Routes share scaling and failure limits |
| [DynamoDB transaction](../backend/db.ts) | Update inventory, shipment, claim, receipt and event together | Claims for one slot contend on a single item |
| [Run-scoped receipt](../backend/claim.ts) | Recover after a lost response without reserving twice | Guarantees last only while the run is valid |
| Separate run per simulation | A replay has fresh inventory | Run IDs do not establish ownership |
| Two-hour application expiry | Reject stale actions while DynamoDB cleans up asynchronously | Physical deletion can occur later |

On retry, check the saved receipt before reading new delay or inventory state. Return the recorded response for a matching payload and HTTP 409 for a changed payload. Retry transient transaction conflicts with bounded jitter and fresh reads. A conflict alone cannot prove the truck was taken. Only confirmed exhausted inventory justifies dropping the truck and recomputing the fallback.

## Consistency and allocation policy

At 12 hours, PNQ-01 gains ₹3,799 over storage by taking the truck. PNQ-02 gains ₹2,177. The system accepts the first successful transaction.

| Simulated reservation | Other lot uses storage | Combined estimated recovery |
|---|---|---:|
| PNQ-01 at ₹81,897 | PNQ-02 at ₹68,747 | ₹1,50,644 |
| PNQ-02 at ₹70,924 | PNQ-01 at ₹78,098 | ₹1,49,022 |

The gap is ₹1,622 under these assumptions. The transaction protects capacity. Maximizing combined recovery would require an explicit allocation policy, such as collecting requests for a short window and comparing incremental gains. That introduces waiting and fairness questions. A fallback is advice only.

## Evidence boundaries

The project's previously reported [live test](../scripts/live.ts) showed one reservation and four fallback responses in five competing calls, and one claim across ten same-key retries. The offline analysis does not rerun those tests. Browser timing includes network latency. Production use would require identity, ownership checks, rate limits, trusted quotes and carrier integration.
