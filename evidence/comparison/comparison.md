# Surge Lab: before vs after

Same scenario (seed 2017, 1,200 citizens in 120 s), same client behaviour (10 s timeout, up to 2 re-taps), same AWS account and quotas.

- before: `before-harvey-1`
- after: `after-harvey-2`

| Metric | v1 (before review) | v2 (after review) |
|---|---|---|
| Citizens reporting | 1,200 | 1,200 |
| Requests sent (incl. re-taps) | 3,050 | 1,200 |
| **Reports lost** (never stored) | 772 (64.3%) | 0 (0.0%) |
| **Critical reports lost** | 181 (62.8%) | 0 (0.0%) |
| Duplicates created by re-taps | 3 | 0 |
| Stored but citizen was told it failed | 9 | 0 |
| Mean attempts per citizen | 2.54 | 1 |
| Accepted on first try | 212 (17.7%) | 1,200 (100.0%) |
| Accept latency p50 / p95 (client) | 2.22 s / 5.47 s | 0.64 s / 0.72 s |
| Visible to responders p50 / p95 | 2.92 s / 7.71 s | 0.68 s / 0.69 s |
| Critical time-to-triage p50 / p95 | 5.84 s / 10.17 s (n=107) | 11.39 s / 62.14 s (n=288) |
| Standard time-to-triage p50 / p95 | 5.82 s / 10.37 s (n=321) | 117.82 s / 212.65 s (n=912) |
| Critical recall (P1/P2) on stored reports | 98.1% | 100.0% |
| Triage engine mix | {} | {"nova-lite": 1199, "nova-micro": 1} |
| HTTP outcomes | {"200": 419, "500": 2608, "502": 6, "timeout": 17} | {"202": 1200} |
| API 5XX (CloudWatch) | 2644.0 | 0.0 |
| Lambda throttles (CloudWatch) | 3555.0 | 0.0 |
| Bedrock throttles (CloudWatch) | 358.0 | 169.0 |
| Lambda account concurrency limit | 10 | 10 |
