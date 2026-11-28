# Which recommendation we implemented, and why

**Source:** the Agent Toolkit `aws-well-architected-review` skill (`review/01-before/aws-well-architected-review-report.md`).
- **Review type:** full framework review of all 261 best practices, plus the Generative AI Lens (51 best practices).
- **Inputs:** the code at tag `v1.0-before-review` and the live `FirstSignal-Before` stack.

## What the review said

| | |
|---|---|
| Overall maturity | **2.4 / 5** |
| Findings | 5 Critical, 36 High, 98 Medium, 69 Low (plus 3 Critical and 3 High from the GenAI Lens) |

The findings fall into six root causes:

| Root cause | Critical / High BPs (examples) | Evidence |
|---|---|---|
| **RC-1 Synchronous, quota-coupled intake** | **REL01-BP03**, **REL04-BP02**, **REL05-BP01**, **PERF02-BP04** (Critical); GENOPS02-BP03, GENREL01-BP01, GENREL03-BP01 (lens Critical); REL04-BP04, REL05-BP02/03/07, REL10-BP03 … (High) | **Measured.** The Surge Lab replayed 1,200 citizens in 120 s: **772 reports lost (64%)**, including **181 of 288 critical ones**. CloudWatch recorded 3,555 Lambda throttles, 358 Bedrock throttles and 2,644 API 5XX. |
| RC-2 No detection or on-call | **OPS06-BP01** (Critical), REL06-BP03, OPS06-BP03, REL11-BP01 … | Live config shows **0 alarms**, and the P1 SNS topic has 0 subscribers. |
| RC-3 No data protection or DR | REL09-BP01/03, REL13-BP01/02 | PITR off, `RemovalPolicy.DESTROY`, 0 backup plans |
| RC-4 Unprotected public AI endpoints | SEC05-BP03, **GENSEC04-BP02**, GENSEC02-BP01 | **Measured after the review.** 3 of 12 prompt-injection attacks (25%) hijacked triage into P1 (`evidence/before/injection/`). |
| RC-5 No tests, deployment gates or rollback | OPS03-BP02, OPS04-BP02, REL08-BP02 | No test files; `deploy.ps1` deploys straight to the only stage |
| RC-6 Account foundations | FND02-BP02 | Long-lived admin IAM user keys |

## The headline fix: storage-first, surge-absorbing intake (RC-1)

We ranked the root causes on four factors:

- **Human impact.** RC-1 was the only finding with *measured* life-safety harm at the workload's own design load. In the scenario the product exists for, 63% of people who reported "someone is trapped" never reached a responder.
- **Measurability.** RC-1 can be re-measured with the identical, seeded Surge Lab run (same 1,200 citizens, same retry behaviour, same account quotas). The before and after can be compared exactly.
- **Leverage.** One architectural change closes 4 framework Criticals and 3 lens Criticals, and roughly 15 Highs.
- **The skill's own prioritisation.** The review's Eisenhower matrix places RC-1 in **Plan**. It names RC-1 as recommendation #1 and the single strongest improvement.

The AI triage was already accurate: 98.1% critical recall on the reports that got through. The problem was purely architectural, so we did **not** touch the model. We changed how reports flow.

## Also fixed, because they protect the headline fix

Each item comes from the review's "Do First" quadrant and is cheap.

| Item | Addresses |
|---|---|
| Alarms (critical-lane wait, DLQ depth, intake 5XX, worker errors, Bedrock throttling) to an ops topic, plus a CloudWatch dashboard | OPS06-BP01, REL06-BP03 |
| Idempotent intake on `clientReportId` | REL04-BP04 |
| API stage and method throttling | REL05-BP02 |
| Per-lane concurrency budgets (bulkheads) | REL10-BP03 |
| Bedrock Guardrail (prompt-attack filter) on citizen input, plus spotlighting the untrusted text in the prompt. Flagged reports go to human review instead of being dispatched automatically. | GENSEC04-BP02 |
| PITR, deletion protection, RETAIN, S3 versioning and lifecycle rules | REL09-BP01 |
| X-Ray tracing, API access logs, 30-day log retention, arm64 Lambdas, least-privilege Bedrock ARNs, CloudFront security headers | Delegate-quadrant items |

## Not done (yet), and why

| Item | Why it waits |
|---|---|
| Multi-Region DR (REL13) | Plan or Strategic quadrant, too big for this iteration |
| CI/CD with tests and rollback (RC-5) | The Surge Lab acts as the regression check for now |
| WAF (SEC05-BP03) | API throttling is in place first |
| Identity Center migration (FND02-BP02) | Needs the account owner |
| Lambda quota increase | Deliberately **not** requested, so v1 and v2 are compared under the *same* 10-concurrency limit |

They are tracked in the review's remediation plan.
