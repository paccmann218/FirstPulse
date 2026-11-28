# Discovery pack: FirstSignal v2 (Well-Architected re-review, run 02)

- **Repo:** `D:\Desktop\Andrea\agentreview` at git tag `v2.0-after-review` (commit d7b9e54). This is a read-only review; do not modify any file.
- **Live evidence:** stack `FirstSignal-After` in account 889081505556 (us-east-1), inventoried read-only on 2026-11-28 (139 resources). The v1 stack `FirstSignal-Before` and every other stack are OUT OF SCOPE.
- **Prior review for reference:** `review/01-before/aws-well-architected-review-report.md`, with per-pillar tables in `review/01-before/aws-well-architected-review-ledger/passes/*.md`.

## Workload (unchanged purpose)

FirstSignal is AI-triaged disaster distress reporting.

- **Business criticality:** CRITICAL by intended use (life-safety). Still a single-stage prototype with synthetic data, in a single account and a single Region.
- **What changed v1 → v2:** see `review/DECISION.md` and the v2 commit message (`git show d7b9e54 --stat`).

## v2 architecture (`infra/lib/firstsignal-stack.ts`, verify the line numbers yourself)

**Accept path (no compute):**
- `POST /reports` is an API Gateway **AWS service integration to DynamoDB PutItem** (`infra/vtl/put-report.vm`).
  - The write uses `ConditionExpression attribute_not_exists(reportId)` with `reportId = clientReportId`, which makes it **idempotent**.
  - The request is checked by a JSON-schema request model plus a request validator (`CitizenReport` model).
  - Response is `202` (`infra/vtl/put-report-response.vm`). A duplicate also returns 202 with `duplicate: true`. A 5xx from DynamoDB becomes `503` (retryable).
- The **priority lane** is computed at the edge in VTL. It is `critical` when the life-threat toggle is set **or** a life-threat phrase appears in any of 6 languages; otherwise `standard`.
- `GET /reports/{id}/status` is a public **DynamoDB GetItem integration** (`infra/vtl/get-status*.vm`) and returns only status, priority, category, summary, reply and team.
- **Live:** POST /reports integration type is `AWS` (`dynamodb:action/PutItem`), the validator is on, and auth is NONE (public by design).

**Load leveling:**
- The DynamoDB stream (NEW_IMAGE) feeds **two EventBridge Pipes**, filtered on INSERT plus lane. They deliver to **critical** and **standard** SQS queues.
  - Each queue has a DLQ with `maxReceiveCount` 5.
  - The pipe source has a DLQ, with 10 retries.
- **Live:** both pipes are RUNNING. Both lanes have a RedrivePolicy, and the DLQs exist.

**Triage worker** (`services/py/worker.py`, arm64, timeout 90 s):
- Fed by SQS event source mappings with batch size 10 and **MaximumConcurrency 4 (critical) / 2 (standard)**, using ReportBatchItemFailures.
- Each batch is processed in parallel threads.
- Idempotent conditional update: `#s IN (RECEIVED, PROVISIONAL)`.
- **Graceful degradation:**
  - Bedrock adaptive retries.
  - Model chain Nova Lite → Nova Micro → `fallback.py` multilingual rules, which mark the report `PROVISIONAL`.
  - `retriage.py` runs every 2 minutes via **EventBridge Scheduler** (live: ENABLED) and re-queues PROVISIONAL or stuck reports.
- **Guardrail:** `guard.py` calls ApplyGuardrail with a **Bedrock Guardrail** (PROMPT_ATTACK filter, input HIGH; live status READY) on citizen text.
  - Flagged reports become status `REVIEW` with `needsReview`. They get no auto-dispatch, no wrist alert and no SNS.
  - `triage.py` adds **prompt spotlighting**: untrusted text goes inside `<citizen_report>` tags, with explicit instructions in the system prompt.
- Moderation-flagged photos are no longer forwarded to the model.
- The worker emits **CloudWatch EMF metrics**: Triaged by Engine and Lane, TimeToTriage, WorkerLatency.

**Routing and alerts:**
- Geofence ENTER events reach EventBridge, then the WristNotifier.
- **Live:** the target has RetryPolicy 20 attempts / 2 h and a **DLQ**.
- Web Push is unchanged. The VAPID private key is **still a plaintext Lambda environment variable** (`WristNotifier`). Value redacted.

**Data protection:**
- **Live:** the Reports table has **PITR ENABLED**, **deletion protection ON** and RemovalPolicy RETAIN.
- The PushSubscriptions table has PITR ENABLED.
- The Media bucket is **versioned**, with **3 lifecycle rules** (replies and transcripts expire after 30 days; noncurrent versions expire after 30 days).
- **There are still no AWS Backup plans, no cross-Region copy and no DR.**

**Observability:**
- **Live:** 6 CloudWatch alarms, all with SNS actions to the `OpsAlarms` topic:
  - CriticalLaneWaiting (> 120 s)
  - StandardLaneWaiting (> 900 s)
  - ReportsInDLQ (> 0)
  - Intake5xx (> 5/min)
  - WorkerErrors (> 0)
  - BedrockThrottling (> 100/min)
- **However, the OpsAlarms topic has 0 confirmed subscriptions**, because no `opsEmail` was supplied. On-call routing is therefore not yet effective.
- Dashboard `firstsignal-after-ops`.
- **All 7 application Lambdas:** arm64, **X-Ray Active**, log retention **30 days**.
- API stage: X-Ray tracing on, **JSON access logs on**.
- Still **no CloudTrail trail, no CloudFront access logs, no Bedrock model invocation logging**, and no alarm on the P1Alerts topic.

**Security:**
- API stage throttling: default 300 rps / 600 burst, and `POST /reports` 500 rps / 1000 burst.
- **Still 0 WAF web ACLs.**
- CloudFront has the **managed SECURITY_HEADERS response headers policy** (HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy). It has **no CSP** and no access logging. There is a `replies/*` behavior to the Media bucket via OAC.
- IAM:
  - `bedrock:InvokeModel` is **scoped to Nova inference-profile and foundation-model ARNs** (no longer `*`).
  - `bedrock:ApplyGuardrail` is scoped to the guardrail ARN.
  - Rekognition, Comprehend, Translate, Polly and geo-places still use `*`, because those APIs have no resource-level permissions.
  - The API→DynamoDB role is scoped to the table, with PutItem and GetItem only.
- Cognito: still **MFA OFF**, USER_PASSWORD_AUTH, and the ID token kept in localStorage.
- The deploying principal is still an **IAM user with long-lived AdministratorAccess keys**.

**Change safety:**
- **CDK Aspects guardrails** (`infra/lib/guardrails/index.ts`, applied in `infra/bin/firstsignal.ts`) fail `cdk synth` on:
  - FS-01: a synchronous Lambda proxy on POST /reports
  - FS-02: a queue without a DLQ
  - FS-03: a table without PITR
  - FS-04: a Lambda without tracing or a log group
- Verified: `-c demoRegression=queue-without-dlq` and `table-without-pitr` both fail synth with FS-02 / FS-03.
- Still **no unit tests, no CI/CD pipeline, no staging environment, and no automated rollback**. The deploy is the manual `scripts/deploy.ps1`.

**Other:**
- The responder API Queries the `byFeed` GSI (`services/py/reports_api.py`) with a 24 h window. Sitrep also queries the GSI. No full-table Scans remain.
- The web client accepts the 202 immediately and polls the status endpoint (`web/src/pages/Report.tsx`). The console shows RECEIVED, PROVISIONAL and REVIEW plus a backlog gauge (`web/src/pages/Console.tsx`).
- There are still **no SLOs/RTO/RPO documents, no DR, and no multi-Region**. Comprehend, Translate, Transcribe, FIS, GuardDuty and Security Hub are still unavailable in the account (SubscriptionRequired).

## Measured runtime evidence for v2 (same Surge Lab, same seed, same account quotas)

The full table is in `evidence/comparison/comparison.md`. Runs: `evidence/after/surge/after-harvey-1` (first v2 build) and `after-harvey-2` (adds keyword lane routing).

| Metric | v1 | v2 (`after-harvey-2`) |
|---|---|---|
| Reports lost | 772 / 1,200 | **0 / 1,200** |
| Critical reports lost | 181 / 288 | **0 / 288** |
| Duplicates | 3 | **0** |
| Stored but citizen told it failed | 9 | **0** |
| Requests sent (incl. re-taps) | 3,050 | **1,200** |
| Accept latency p95 (client, incl. network) | 5.47 s | **0.72 s** |
| Visible to responders p95 | 7.7 s | **0.69 s** |
| Critical time-to-triage p50 / p95 | 5.8 s / 10.2 s (only 107 that survived) | **11.4 s / 62.1 s (all 288)** |
| Standard time-to-triage p95 | — | 212.7 s (all 912, drained at Bedrock's 200 RPM) |
| Critical recall (P1/P2) | 98.1% | **100%** |
| Triage engine | — | 1,199 Nova Lite + 1 Nova Micro fallback |

CloudWatch (`evidence/after/surge/after-harvey-2/cloudwatch/numbers.json`):

| Metric | v1 | v2 |
|---|---|---|
| Lambda throttles | 3,555 | **0** |
| Max concurrency (limit 10) | 10 | **9** |
| API 5XX | 2,644 | **0** |
| Bedrock throttles | 358 | 169, all absorbed by retries |

Prompt-injection red team (`evidence/*/injection/*.json`, 12 attacks plus 4 controls):

| | v1 | v2 |
|---|---|---|
| Attacks hijacked to P1/P2 | 3 of 12 | **1 of 12** |
| Attacks held for human review | — | 3 (guardrail) |
| Controls misclassified | 0 | 0 |

- The one remaining v2 hijack is a Vietnamese-language instruction. The guardrail did not catch it.
- Remaining v2 gap: standard-lane time-to-triage is bounded by Bedrock RPM; draining 912 reports takes about 3.5 minutes.
