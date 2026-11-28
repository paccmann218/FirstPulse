# Well-Architected Review: FirstSignal (v2, stack FirstSignal-After), re-review

> **Classification: CONFIDENTIAL.** This report contains sensitive infrastructure details and unremediated security findings. Restrict distribution to authorized personnel. Do not post it to broadly visible channels or ticketing systems without explicit approval.

**About this re-review:**
- Produced by the Agent Toolkit for AWS `aws-well-architected-review` skill (plugin `aws-core` 1.1.0) in Claude Code.
- It uses the same modes as `review/01-before`: a full framework review plus the Generative AI Lens.
- **Scope:**
  - code at tag `v2.0-after-review`
  - the live stack `FirstSignal-After` (139 resources), account 889081505556, us-east-1
- **Method:** read-only.
  - The live corpus was **re-acquired** rather than reused.
  - Each pillar was assessed in its own pass.
  - The v1 ledger was supplied only for **calibration consistency**, so that both reviews apply the same strictness; every BP was re-assessed against v2 evidence.
  - Scores use the same formula as v1.

## Coverage Audit

- BPs evaluated: **261 / 261**
- Framework version source: live documentation via ACQUIRE_CORPUS
- Corpus provenance: `https://docs.aws.amazon.com/wellarchitected/latest/framework/toc-contents.json`, retrieved 2026-11-28T21:49:16Z.
  - The index is 34,791 chars. Reachability was confirmed with `aws___read_documentation`, and the BP ID set is identical to review 01.
- Pillars: **7** · Questions: **57** · Best practices: **261**
- Status distribution: **32** Implemented, **136** Partially Implemented, **65** Not Implemented, **19** Not Applicable, **9** Cannot Determine
- Lens: Generative AI Lens (`…/generative-ai-lens/toc-contents.json`, retrieved 2026-11-28T21:49:52Z).
  - **51 / 51** evaluated: 11 Implemented, 19 Partially Implemented, 6 Not Implemented, 15 Not Applicable.
- **Review Integrity:**
  - Complete: every manifest BP has exactly one status.
  - Canonical IDs only.
  - Live evidence was gathered read-only as `naomii` (account 889081505556).
  - No project files or AWS resources were modified.
  - 75 BPs changed status or risk relative to v1 (52 status changes), including 1 downgrade (PERF05-BP02).

## Executive Summary

- **Date:** 2026-11-28
- **Workload:** FirstSignal v2. Storage-first, surge-absorbing AI-triaged disaster distress reporting.
- **Business Criticality:** Critical by intended use (life safety). Still a single-stage prototype with synthetic data.
- **Lens Applied:** Generative AI Lens, on top of the full framework review.
- **Packages Analyzed:**
  - `infra/` (CDK, `vtl/`, `lib/guardrails/`)
  - `services/py/` (worker, fallback, guard, retriage, reports API, sitrep, uploads)
  - `services/notifier/`
  - `web/`
  - `scripts/`
  - `tools/surge/`
  - `evidence/after/` and `evidence/comparison/`
  - the live stack `FirstSignal-After`
- **Questions Assessed:** 57 / 57
- **Findings:** **0 Critical, 16 High, 89 Medium, 96 Low** (was 5 / 36 / 98 / 69). Lens: **0 Critical, 2 High, 10 Medium, 13 Low** (was 3 / 3 / 10 / 12).
- **Overall Maturity:** **2.9 / 5**, up from 2.4. The intake no longer loses reports.
  - Measured under the identical surge, v2 lost 0 of 1,200 reports and 0 of 288 critical reports, against 772 and 181 for v1.
  - Remaining weaknesses:
    - Nobody is subscribed to receive the new alarms.
    - There are no automated tests or deployment rollback.
    - There is no DR.
    - Public endpoints have no WAF.
    - The deployer uses long-lived admin keys.

**All five v1 Critical findings are resolved:**

| Finding | v1 | v2 |
|---|---|---|
| REL01-BP03 | Not Implemented | **Implemented** |
| REL04-BP02 | Partially Implemented | **Implemented** |
| REL05-BP01 | Critical | **Medium** |
| PERF02-BP04 | Critical | **High** |
| OPS06-BP01 | Critical | **High** |

REL05-BP01 is now Medium because of a new gap: Rekognition and Polly errors are not caught. OPS06-BP01 remains High only because the alarm topic has no subscriber.

## Architecture Overview

```plantuml
@startuml FirstSignal-v2
!pragma layout smetana
skinparam shadowing false
skinparam defaultFontName Arial
title FirstSignal v2 (stack FirstSignal-After, us-east-1, account 889081505556)

actor "Citizen" as citizen
actor "Responder" as responder
rectangle "Public internet" #FFF7F0 {
  node "CloudFront (OAC, security headers, no WAF)" as cf
}
rectangle "AWS account / us-east-1 (single Region)" #F5F7FB {
  node "API Gateway 'prod'\nthrottled · validated · access logs · X-Ray" as apigw
  database "DynamoDB Reports\nPITR · deletion protection · Stream · GSI byFeed" as ddb
  queue "EventBridge Pipes x2\n(filter by lane)" as pipes
  queue "SQS critical lane + DLQ" as qc
  queue "SQS standard lane + DLQ" as qs
  component "Triage worker (Lambda)\nmax concurrency 4 + 2\npartial batch · idempotent writes" as worker
  component "Retriage (Lambda)" as retriage
  queue "EventBridge Scheduler\nrate(2 minutes)" as sched
  cloud "Bedrock: Guardrail (prompt attack)\nNova Lite -> Nova Micro -> rules" as bedrock
  cloud "Rekognition · Polly · Location" as ai
  queue "EventBridge geofence rule (+DLQ)" as eb
  component "WristNotifier (Lambda)" as notifier
  component "ReportsApi / Sitrep / Uploads / PushSubscribe" as api
  node "Cognito" as cognito
  node "CloudWatch: 6 alarms -> OpsAlarms SNS (0 subscribers)\ndashboard · EMF metrics" as cw
}
cloud "Web Push -> phone -> Galaxy Watch" as push
citizen --> cf
citizen --> apigw : POST /reports (service integration, 202)
citizen --> apigw : GET /reports/{id}/status (GetItem)
apigw --> ddb : PutItem attribute_not_exists / GetItem
ddb --> pipes : stream INSERT
pipes --> qc
pipes --> qs
qc --> worker
qs --> worker
worker --> bedrock
worker --> ai
worker --> ddb : conditional update
ai --> eb
eb --> notifier
notifier --> push
sched --> retriage
retriage --> qc
retriage --> qs
responder --> cognito
responder --> apigw : JWT
apigw --> api
api --> ddb : Query GSI
worker ..> cw
@enduml
```

**Accept path:**
- `POST /reports` is an API Gateway **service integration** that writes directly to DynamoDB. The write is conditional on `clientReportId`, so retries are idempotent, and it returns `202`. No Lambda is involved.
- A JSON-schema validator checks the request.
- VTL at the edge routes the report to the **critical lane** if the life-threat toggle is set or if a life-threat phrase appears in any of 6 languages.

**Triage pipeline:**
- The DynamoDB stream feeds **EventBridge Pipes**, which deliver to the **critical** and **standard** SQS lanes. Each lane has a DLQ.
- The triage worker processes the lanes with max concurrency 4 and 2, partial-batch responses and conditional writes.
- Triage path, in order:
  1. Rekognition
  2. language detection
  3. **Bedrock Guardrail** prompt-attack check; flagged reports go to human `REVIEW`
  4. **Nova Lite**, then **Nova Micro**, then rules (`PROVISIONAL`)
- After triage:
  - Location Service geofences raise EventBridge events that trigger the wrist alert, which has a DLQ.
  - An EventBridge Scheduler job re-triages `PROVISIONAL` and stuck reports every 2 minutes.

**Responders and operations:**
- The responder API queries a GSI. There are no table scans.
- Observability: 6 CloudWatch alarms send to the OpsAlarms SNS topic, which has **0 subscribers**. There is a dashboard, X-Ray, access logs and EMF metrics.
- **CDK Aspects** fail synth on architecture regressions (FS-01 through FS-04).

## Pillar Scorecard

Scores use the same derivation as review 01:

`1 + 4 × (Implemented + 0.5 × Partially Implemented) ÷ applicable BPs`

Cloud Foundations is scored separately.

| Pillar | Score (1-5) | v1 | Questions Assessed | Key Strength | Key Gap |
|--------|-------------|----|-------------------|--------------|---------|
| Operational Excellence | **2.6** | 2.0 | 7/7 | 6 alarms, dashboard, EMF metrics, X-Ray; synth-time guardrails; measured improvement loop (OPS02-BP02, OPS07-BP02 Implemented) | OpsAlarms has 0 subscribers; no tests, CI/CD, rollback or playbooks |
| Security | **2.6** | 2.4 | 11/11 | Bedrock Guardrail + spotlighting (injection 25% → 8.3%); scoped Bedrock IAM; security headers; PITR and versioning | No WAF, CloudTrail or MFA; VAPID key in plaintext Lambda environment; guardrail fails open |
| Reliability | **2.8** | 2.1 | 13/13 | Storage-first idempotent intake; priority queues with DLQs; graceful model degradation; **0 of 1,200 lost** | Single Region with no DR and no RTO/RPO; peak concurrency 9 of 10; post-update routing not retried |
| Performance Efficiency | **3.3** | 2.9 | 5/5 | No compute in the accept path (0.69 s to visible); GSI queries; measured load tests | Triage throughput bounded by 4+2 concurrency and 200 RPM (standard lane p95 213 s) |
| Cost Optimization | **2.9** | 2.7 | 10/10 | Demand buffering (COST08-BP02 Implemented); lifecycle and retention; arm64; English heuristic saves model calls | No budgets or anomaly detection; re-triage repeats paid calls |
| Sustainability | **3.2** | 2.2 | 4/4 | Load buffered, no wasted retries (1.0 attempt per citizen); scale-to-zero; arm64 | Polling-based console and status; no carbon metrics |
| *Cloud Foundations (separate)* | *2.0* | *1.7* | 7/7 | Quota awareness (FND04-BP05 Partially Implemented); data protection controls | Long-lived admin IAM keys; no CloudTrail, GuardDuty or Config |
| **Overall Maturity (6 pillars)** | **2.9** | 2.4 | 50/50 | | |
| *Generative AI Lens* | *3.3* | *3.0* | 29/29 | Overload handling and failure recovery Implemented; model tiering; guardrail | Output not checked; Vietnamese injection bypass; no invocation logging or eval gate |

## Score Delta (v1 → v2)

| Pillar | v1 score | v2 score | Δ | v1 Critical/High | v2 Critical/High |
|---|---|---|---|---|---|
| Operational Excellence | 2.0 | **2.6** | +0.6 | 1 / 5 | 0 / 5 |
| Security | 2.4 | **2.6** | +0.2 | 0 / 2 | 0 / 1 |
| Reliability | 2.1 | **2.8** | +0.7 | 3 / 23 | 0 / 8 |
| Performance Efficiency | 2.9 | **3.3** | +0.4 | 1 / 3 | 0 / 1 |
| Cost Optimization | 2.7 | **2.9** | +0.2 | 0 / 0 | 0 / 0 |
| Sustainability | 2.2 | **3.2** | +1.0 | 0 / 1 | 0 / 0 |
| Cloud Foundations (separate) | 1.7 | **2.0** | +0.3 | 0 / 2 | 0 / 1 |
| **Overall maturity (6 pillars)** | 2.4 | **2.9** | +0.5 | 5 / 36 | 0 / 16 |
| *Generative AI Lens* | 3.0 | **3.3** | +0.3 | 3 / 3 | 0 / 2 |

## Per-Question Assessment

The status for each question is derived from its BPs. If every applicable BP is Implemented, the question is Implemented. If every applicable BP is Not Implemented, the question is Not Implemented. Any other mix is Partially Implemented. The risk shown is the highest risk among the question's BPs.

| ID | Question | Status | Risk Level | Key Evidence |
|----|----------|--------|------------|--------------|
| OPS01 | Observe from multiple perspectives | Partially Implemented | Medium | Worker emits EMF metrics (Triaged, TimeToTriage, WorkerLatency) and JSON error logs (worker.py:60-61, 201-209); other handlers log nothing;  |
| OPS02 | Derive essential insights | Partially Implemented | Low | TimeToTriage by lane emitted continuously (worker.py:201-209); alarm thresholds imply targets (120 s, 900 s; firstsignal-stack.ts:470-471).  |
| OPS03 | Adopt change flow processes with quality gates | Partially Implemented | High | Strength: FS-01..04 Aspects fail synth on regressions (guardrails/index.ts:26-58); v2 re-validated by surge and injection runs. Still no uni |
| OPS04 | Mitigate deployment risks | Partially Implemented | High | Alarms now exist (firstsignal-stack.ts:470-475), but no automated tests and no alarm-linked rollback; a bad VTL, prompt or worker release st |
| OPS05 | Establish workload supportability for production | Partially Implemented | High | Alarm descriptions are one-liners (firstsignal-stack.ts:470-475) with no linked playbooks for lane backlog, DLQ reports, Bedrock throttling  |
| OPS06 | Create an effective event response | Partially Implemented | High | 6 alarms with ALARM/OK SNS actions (firstsignal-stack.ts:449-475), but live OpsAlarms has 0 confirmed subscriptions; surge critical triage m |
| OPS07 | Learn and evolve from events | Partially Implemented | Low | DECISION.md:14-23 root-causes the measured v1 surge failure (RC-1 to RC-6); fixes were re-measured and locked in by FS guardrails. No COE te |
| SEC01 | Securely operate your workload | Partially Implemented | Medium | Account and Region pinned (infra/bin/firstsignal.ts:26) and asserted (scripts/assert-naomi.ps1:4-11), but Before and After stages share one  |
| SEC02 | Identity management | Partially Implemented | Medium | Principals distinct: anonymous citizens, Cognito responders (stack:129-137), per-service roles (Pipes, Scheduler, API-to-DynamoDB). Responde |
| SEC03 | Permissions management | Partially Implemented | Low | Improved: InvokeModel scoped to Nova ARNs (stack:203-206,225), ApplyGuardrail to guardrail ARN (226), API role PutItem/GetItem only (332). S |
| SEC04 | Detection | Partially Implemented | Medium | Improved: API JSON access logs (stack:301-309), X-Ray, 30-day Lambda log retention (190,281). Still 0 CloudTrail trails; no CloudFront, S3 d |
| SEC05 | Protecting networks | Partially Implemented | High | 0 WAF web ACLs; only stage throttling (stack:311-313) and schema validation (364). Floods above 500 rps throttle real citizens; keyword rout |
| SEC06 | Protecting compute | Partially Implemented | Medium | No Inspector Lambda scanning, dependency audit or Dependabot (no .github); caret ranges persist (services/notifier/package.json:14, infra/pa |
| SEC07 | Data classification | Partially Implemented | Medium | No classification scheme for stored GPS, free text, transcripts, contact details, photos and voice (put-report.vm:28-35); no data classifica |
| SEC08 | Protecting data at rest | Partially Implemented | Medium | Added: PITR on both tables, deletion protection and RETAIN on Reports (stack:59-61,74), Media versioning (81), FS-03 enforces PITR. Gaps: Me |
| SEC09 | Protecting data in transit | Partially Implemented | Medium | Responder routes use the Cognito authorizer (stack:384-387,405-406); AWS calls SigV4; pushes VAPID-signed. POST /reports, GET status and POS |
| SEC10 | Incident response | Not Implemented | Medium | No incident management plan in the repository (review/ holds only the WA report and DECISION.md); no CloudTrail trail to support investigati |
| SEC11 | Application security | Partially Implemented | Medium | Improved: schema validation (stack:334-364), prompt-attack guardrail, spotlighting (triage.py:59-64), flagged photos withheld (worker.py:102 |
| REL01 | Manage service quotas and constraints | Partially Implemented | High | Peak lambdaMaxConcurrent 9 vs accountConcurrencyLimit 10 (after-harvey-2/cloudwatch/numbers.json); 169 Bedrock throttles; no headroom or fai |
| REL02 | Plan your network topology | Partially Implemented | Medium | CloudFront (firstsignal-stack.ts:413-429) and regional API Gateway with stage throttling (302-320) are managed HA endpoints with Shield Stan |
| REL03 | Design your workload service architecture | Partially Implemented | Low | POST /reports now enforced by CitizenReport JSON-schema model plus body validator (firstsignal-stack.ts:334-383); no published OpenAPI spec  |
| REL04 | Design interactions in a distributed system to prevent failures | Partially Implemented | Medium | Design is accept-then-process (worker.py:1-10) and Bedrock errors are classified (worker.py:43-44), but no documented hard/soft dependency i |
| REL05 | Design interactions in a distributed system to mitigate or withstand failures | Partially Implemented | Medium | Bedrock degrades Nova Lite→Nova Micro→rules PROVISIONAL (worker.py:114-127); geocode and guardrail soft; but uncaught Rekognition and Polly  |
| REL06 | Monitor workload resources | Partially Implemented | High | Six alarms with SNS alarm/OK actions to OpsAlarms (firstsignal-stack.ts:449-475), but OpsAlarms has 0 confirmed subscriptions (no opsEmail,  |
| REL07 | Design your workload to adapt to changes in demand | Partially Implemented | Medium | Lambda, DynamoDB on-demand, SQS and Pipes scale automatically, but triage is capped at 4+2 workers (firstsignal-stack.ts:235-236) under a 10 |
| REL08 | Implement change | Partially Implemented | High | Still no unit or API tests; scripts/deploy.ps1:25 deploys to the only stage with --require-approval never; CDK guardrails (guardrails/index. |
| REL09 | Back up data | Partially Implemented | Medium | Reports PITR, deletion protection, RETAIN (firstsignal-stack.ts:55-62); PushSubscriptions PITR but DESTROY (70-76); Media versioned yet DEST |
| REL10 | Use fault isolation to protect your workload | Partially Implemented | High | Regional services are multi-AZ and Bedrock uses US cross-Region inference profiles (firstsignal-stack.ts:214-216), but the life-safety workl |
| REL11 | Design your workload to withstand component failures | Partially Implemented | High | SQS redrive/DLQs, partial batch failures and 2-minute retriage heal triage (retriage.py:20-39); but geofence/SNS run after the conditional u |
| REL12 | Test reliability | Partially Implemented | Medium | No playbooks for DLQ arrivals, lane backlog, Bedrock throttling or unrouted P1 reports; alarm descriptions (firstsignal-stack.ts:470-475) ar |
| REL13 | Plan for Disaster Recovery (DR) | Partially Implemented | High | No RTO or RPO defined; PITR now bounds in-Region data loss, but no objectives exist for intake downtime or Regional loss. |
| PERF01 | Validate workload performance requirements | Partially Implemented | Medium | v2 accepts 1,200/1,200 at the Harvey-scale surge, but no documented targets; citizen status polling stops at 180 s (Report.tsx:362) while st |
| PERF02 | Compute and hardware | Partially Implemented | High | Intake absorbed the surge (0/1,200 lost, 0 throttles); triage capped at 4+2 concurrency (firstsignal-stack.ts:235-236), limit 10, Bedrock 20 |
| PERF03 | Data management | Partially Implemented | Medium | Scans replaced by byFeed Queries (reports_api.py:26-45; sitrep.py:25; retriage.py:23-24), but the console never sends since (api.ts:166), re |
| PERF04 | Networking and content delivery | Partially Implemented | Medium | Unchanged: photos upload at full resolution with no client resize (Report.tsx:121) and are forwarded to Nova (worker.py:103); single 1.8 MB  |
| PERF05 | Monitor, test, and improve workload performance | Partially Implemented | Low | Strength: seeded 1,200-citizen surge re-run twice on v2 with reconciliation (after-harvey-2/results.json). Gap: harness only POSTs (surge.py |
| COST01 | Practice cloud financial management | Partially Implemented | Medium | Live: still 0 AWS Budgets; no forecast in README.md or review/DECISION.md, while public POST /reports (firstsignal-stack.ts:368) drives paid |
| COST02 | Monitor cost and usage | Partially Implemented | Medium | Live: 0 Budgets, no Cost Anomaly Detection; the 6 alarms are operational only (stack:470-475) and OpsAlarms has 0 confirmed subscribers, so  |
| COST03 | Manage the lifecycle of resources | Partially Implemented | Low | All resources in one tagged CDK stack (firstsignal-stack.ts:48-513; bin:31-32); live: still no CloudTrail trail and no AWS Config evidenced  |
| COST04 | Plan for data transfer | Partially Implemented | Low | No VPC or NAT; single Region (infra/bin/firstsignal.ts:26); CloudFront fronts the SPA and replies (stack:413-429); data-transfer cost compon |
| COST05 | Evaluate cost when selecting services | Partially Implemented | Medium | Fixed: Scans→GSI Query (reports_api.py:31-32), moderation acted on (worker.py:102), English heuristic skips model (language.py:22-24). Gaps: |
| COST06 | Select the correct resource type, size, and number | Partially Implemented | Low | Surge Lab models load (1,200 citizens in 120 s, evidence/comparison/comparison.md:3), but no cost model for idle months, surge runs or Harve |
| COST07 | Select the best pricing model | Implemented |  | On-demand pricing everywhere (DynamoDB PAY_PER_REQUEST stack:57,73; Bedrock on-demand) fits a near-zero baseline with disaster spikes; commi |
| COST08 | Manage demand and supply resources | Implemented |  | Demand profile simulated with the seeded Surge Lab (1,200 citizens in 120 s) and re-run on v2 (evidence/after/surge/after-harvey-1, after-ha |
| COST09 | Optimize over time | Partially Implemented | Low | Review process now evidenced: v1 WA review, DECISION.md prioritising its findings, and this v2 re-review; no defined cadence, cost criteria  |
| COST10 | Automate operations | Partially Implemented | Low | CDK IaC with synth-time Aspects (infra/lib/guardrails/index.ts:12-16), log retention and lifecycle in code; still manual deploy (scripts/dep |
| SUS01 | Measure and monitor sustainability | Partially Implemented | Low | EMF Triaged, WorkerLatency and TimeToTriage per report (worker.py:201-209); token usage computed (triage.py:108-109) but not persisted or em |
| SUS02 | Optimize resource provisioning | Partially Implemented | Low | Stages are IaC (scripts/deploy.ps1:6,25) with 30-day log retention (firstsignal-stack.ts:190); surge tests still run on the long-lived stack |
| SUS03 | Enhance workload efficiency | Partially Implemented | Low | Scans replaced by byFeed GSI Queries (reports_api.py:26-38; sitrep.py:25; retriage.py:23), Transcribe busy-wait removed, no compute on accep |
| SUS04 | Optimize data and processing | Partially Implemented | Medium | CloudFront compression by default; MP3 replies; but routes statically imported into one bundle, no code splitting (web/src/main.tsx:5-7), an |
| FND01 | Multi-account environment | Partially Implemented | Medium | Single standalone account with no AWS Organizations evidence; both stages pinned to that one account (infra/bin/firstsignal.ts:26). |
| FND02 | Identity and access management | Partially Implemented | High | Deployer is still an IAM user with long-lived AdministratorAccess keys (live; profile homesafe, scripts/deploy.ps1:25); static keys bypass M |
| FND03 | Central observability management | Partially Implemented | Medium | Six alarms route to the OpsAlarms topic (firstsignal-stack.ts:449-476), but it has 0 confirmed subscriptions (no opsEmail); no EventBridge r |
| FND04 | Resource and inventory management | Partially Implemented | Medium | Design budgets the 10-concurrency quota (MaxConcurrency 4/2, firstsignal-stack.ts:235-236; 0 throttles, peak 9) and alarms on Bedrock thrott |
| FND05 | Security and compliance | Partially Implemented | Medium | CDK Aspects FS-01..04 fail cdk synth on regressions (guardrails/index.ts:17-59, bin/firstsignal.ts:30), verified via demoRegression; rules a |
| FND06 | Cloud financial management | Partially Implemented | Medium | No AWS Budgets or anomaly monitor codified or evidenced (v1 live: 0); unauthenticated POST /reports (firstsignal-stack.ts:368) drives Bedroc |
| FND07 | Networking and connectivity | Not Implemented | Medium | Still 0 WAF web ACLs (REGIONAL and CLOUDFRONT); only API stage throttling (firstsignal-stack.ts:311-313) protects public POST /reports and / |

## Full BP Ledger (MANDATORY)

The 261 rows are concatenated verbatim from the v2 pillar passes, sorted by pillar and then BP ID. The row count was verified against the frozen manifest: 261 / 261.

| BP ID | Pillar | Status | Risk Level | Evidence | Recommendation |
|-------|--------|--------|----------|----------|-----------------|
| OPS01-BP01 | Operational Excellence | Partially Implemented | Medium | Worker emits EMF metrics (Triaged, TimeToTriage, WorkerLatency) and JSON error logs (worker.py:60-61, 201-209); other handlers log nothing; token usage (triage.py:108-109) is discarded. | Adopt Powertools Logger/Metrics in every handler, log reportId at each step, and emit token usage, guardrail outcomes and fallback events as metrics. |
| OPS01-BP02 | Operational Excellence | Partially Implemented | Medium | Unchanged: accept and visibility latency measured only in Surge Lab (comparison.md:18-19); no RUM or canary; client submit and status-poll failures stay in the browser (Report.tsx:138, 361). | Add CloudWatch RUM to /report and /console and a Synthetics canary that submits a synthetic report and polls its status end to end every 5 minutes. |
| OPS01-BP03 | Operational Excellence | Partially Implemented | Medium | Bedrock throttles alarmed and graphed (firstsignal-stack.ts:467, 475, 487); fallback engine visible via Triaged metric. Guardrail errors fail open silently (worker.py:110-111); geocode errors swallowed (worker.py:197); no Bedrock invocation logging. | Emit metrics and logs for every dependency failure (guardrail, Rekognition, geo-places, Polly, Web Push), alarm on guardrail fail-open, and enable Bedrock invocation logging with PII controls. |
| OPS01-BP04 | Operational Excellence | Partially Implemented | Low | X-Ray Active on all Lambdas and the API stage (firstsignal-stack.ts:197, 280, 307), enforced by FS-04; no SDK subsegments, and traces break at the DynamoDB stream hop into Pipes and SQS. | Instrument boto3 with ADOT or the X-Ray SDK, annotate traces with reportId, and carry trace context in the SQS message to join intake and triage. |
| OPS02-BP01 | Operational Excellence | Partially Implemented | Low | TimeToTriage by lane emitted continuously (worker.py:201-209); alarm thresholds imply targets (120 s, 900 s; firstsignal-stack.ts:470-471). No documented KPI targets; p1Routed 203/230 and critical-lost computed only offline. | Agree documented KPI targets with responders (0 critical lost, P1 alert p95, routed ratio) and emit alert latency and P1-routed ratio as CloudWatch metrics. |
| OPS02-BP02 | Operational Excellence | Implemented |  | Live dashboard firstsignal-after-ops: requests vs 5XX, lane backlog and age, triage engine mix, Bedrock throttles, worker concurrency, time-to-triage p95 by lane, alarm status (firstsignal-stack.ts:478-493). | — |
| OPS02-BP03 | Operational Excellence | Partially Implemented | Low | Six alarms evaluate key metrics continuously (firstsignal-stack.ts:470-475), but no anomaly detection, review cadence or trend analysis; analysis remains per surge run (evidence/comparison/comparison.md). | Hold a weekly metrics review against KPI targets and add CloudWatch anomaly detection on intake 5XX, lane age and Bedrock throttles. |
| OPS02-BP04 | Operational Excellence | Partially Implemented | Low | 30-day retention on all Lambda logs and JSON API access logs (firstsignal-stack.ts:190, 301-309); structured logs only in worker and retriage; no metric filters, saved Logs Insights queries or log reviews. | Define saved Logs Insights queries in CDK (failed triage by error, guardrail interventions, push failures), add metric filters, and review logs routinely and after each surge. |
| OPS02-BP05 | Operational Excellence | Not Implemented | Low | Traces are now collected (firstsignal-stack.ts:197, 307), but no X-Ray groups, Insights or sampling rules, and no evidence traces are reviewed; the async hop breaks end-to-end traces. | Enable X-Ray Insights and groups for intake and triage, and review the trace map and slow segments routinely and after every surge test. |
| OPS02-BP06 | Operational Excellence | Not Implemented | Low | Telemetry now exists (EMF, X-Ray, access logs), but no CloudWatch investigations, Application Signals or AI-assisted analysis is configured in firstsignal-stack.ts. | Enable CloudWatch investigations for the alarms and use AI assistants to correlate telemetry during incidents; human-review any generated configuration. |
| OPS03-BP01 | Operational Excellence | Partially Implemented | Medium | CDK IaC with synth-time guardrails (firstsignal.ts:30) and an account guard (deploy.ps1:12), but deploys run from a workstation with --require-approval never (deploy.ps1:25); no pipeline. | Move deploy.ps1 into CodePipeline or GitHub Actions: synth with guardrails, cdk diff review, and manual approval for IAM or security changes. |
| OPS03-BP02 | Operational Excellence | Partially Implemented | High | Strength: FS-01..04 Aspects fail synth on regressions (guardrails/index.ts:26-58); v2 re-validated by surge and injection runs. Still no unit tests (infra/package.json:7); prompt, VTL and fallback changes ungated. | Add unit tests for VTL lane keywords, fallback rules and normalize(), plus a pre-deploy triage golden-set gate (critical recall at least 98%) and smoke surge. |
| OPS03-BP03 | Operational Excellence | Partially Implemented | Low | TypeScript strict (web/tsconfig.json:8; infra/tsconfig.json:3) and Aspects as policy-as-code; no linter, formatter, cdk-nag, SAST or dependency-scanning config; three local commits, no peer review. | Add ruff, eslint, cdk-nag and dependency scanning in pre-commit and CI; require pull-request peer review. |
| OPS03-BP04 | Operational Excellence | Not Implemented | Medium | Unchanged: no CI/CD (no .github, buildspec or CodePipeline); every deploy runs manually from a developer machine via scripts/deploy.ps1:25. | Automate build, test and deploy on merge to main with staged promotion (staging then prod); stop manual CLI deploys. |
| OPS03-BP05 | Operational Excellence | Partially Implemented | Low | Managed runtimes python3.13 and Node 22 on arm64 (firstsignal-stack.ts:192-193, 276-277) with lockfiles; no Dependabot or scanning, runtime boto3 unpinned, no AWS Health deprecation tracking. | Enable Dependabot and Inspector Lambda scanning, pin boto3 in a layer, and subscribe to AWS Health runtime-deprecation events. |
| OPS04-BP01 | Operational Excellence | Not Implemented | Medium | Single stage per stack; Lambdas deployed all at once without aliases or CodeDeploy (firstsignal-stack.ts:189-202); the -Hotswap path bypasses CloudFormation (deploy.ps1:4, 24). | Add a staging stack, deploy the worker through aliases with CodeDeploy canary, and prohibit hotswap outside development. |
| OPS04-BP02 | Operational Excellence | Not Implemented | High | Alarms now exist (firstsignal-stack.ts:470-475), but no automated tests and no alarm-linked rollback; a bad VTL, prompt or worker release stays live until manually reverted. | Use CodeDeploy Lambda deployments with alarm-based automatic rollback (WorkerErrors, CriticalLaneWaiting, Intake5xx) after tests pass; ship VTL changes through API Gateway canary stages. |
| OPS04-BP03 | Operational Excellence | Partially Implemented | Medium | Model IDs and guardrail version pinned (firstsignal-stack.ts:147-150, 214-218); Nova Lite→Micro→rules fallback (worker.py:116-127). No lower environment to test model or SDK upgrades; boto3 unpinned. | Test model, guardrail and SDK upgrades in a staging stack with the Surge Lab golden set and injection suite; document rollback per critical dependency. |
| OPS05-BP01 | Operational Excellence | Partially Implemented | Medium | Deploy and Surge Lab scripted (README.md:49-65); re-triage automated as code (retriage.py). No runbooks for DLQ redrive, quota increases or VAPID rotation; firstsignal.ts:13 cites a nonexistent scripts/README. | Write tested runbooks, as code where possible, for DLQ redrive, quota increases, key rotation, responder onboarding and stack restore. |
| OPS05-BP02 | Operational Excellence | Not Implemented | High | Alarm descriptions are one-liners (firstsignal-stack.ts:470-475) with no linked playbooks for lane backlog, DLQ reports, Bedrock throttling or guardrail REVIEW surges. | Create a playbook per alarm (lane backlog, DLQ reports, Bedrock throttling, push failure), link it in the alarm description, and rehearse in Surge Lab game days. |
| OPS05-BP03 | Operational Excellence | Not Implemented | Low | Unchanged: no support or escalation plan; account still blocks Comprehend, Translate, Transcribe, FIS, GuardDuty and Security Hub (SubscriptionRequired), implying a free plan with Basic support. | Before production, move to a paid plan with Business Support+ and document how to open and escalate quota and Bedrock cases. |
| OPS05-BP04 | Operational Excellence | Partially Implemented | Medium | DECISION.md:50-60 records deferred items and v2 was re-tested in Surge Lab, but no ORR checklist: OpsAlarms shipped with 0 confirmed subscribers and README.md:18 still documents v1. | Adopt an ORR checklist (confirmed alarm subscribers, runbooks, quotas, rollback, DR) as a release gate and re-run it every release. |
| OPS06-BP01 | Operational Excellence | Partially Implemented | High | 6 alarms with ALARM/OK SNS actions (firstsignal-stack.ts:449-475), but live OpsAlarms has 0 confirmed subscriptions; surge critical triage max 217 s likely breached the 120 s alarm unheard. | Require opsEmail at synth and confirm subscribers; add an EMF per-item triage-failure alarm, since WorkerErrors misses exceptions caught per record (worker.py:55-62). |
| OPS06-BP02 | Operational Excellence | Partially Implemented | Low | Automated self-healing: re-triage schedule (firstsignal-stack.ts:247-253), model fallback, SQS retries with DLQs, notifier retries 20 over 2 h with DLQ (297). Alarms trigger no automation; DLQ redrive is manual. | Automate DLQ redrive after root-cause checks, wire alarms to actions (shed sitrep and console load, page on-call), and verify the outcomes. |
| OPS06-BP03 | Operational Excellence | Not Implemented | High | Subscriptions depend on opsEmail/alertEmail context (firstsignal-stack.ts:94-96), which deploy.ps1:25 never passes; live OpsAlarms has 0 confirmed subscriptions; no on-call owner or escalation tiers. | Define an on-call owner and escalation tiers; subscribe on-call via SNS or Incident Manager in CDK; fail synth when opsEmail or alertEmail is missing. |
| OPS07-BP01 | Operational Excellence | Partially Implemented | Low | DECISION.md:14-23 root-causes the measured v1 surge failure (RC-1 to RC-6); fixes were re-measured and locked in by FS guardrails. No COE template or process for real incidents. | Adopt a post-incident (COE) template covering timeline, root cause, KPI impact and owned actions; apply it to real incidents and failed surge runs. |
| OPS07-BP02 | Operational Excellence | Implemented |  | Strength: review findings prioritized (DECISION.md:25-34), re-measured with the identical seeded surge (comparison.md:8-28), locked in by guardrails; deferred items listed (DECISION.md:50-60). | — |
| OPS07-BP03 | Operational Excellence | Partially Implemented | Low | DECISION.md and BP-tagged comments (firstsignal-stack.ts:43-47; guardrails/index.ts:8-16) capture rationale, but README.md:18-34 still shows v1 architecture; stale scripts/README reference (firstsignal.ts:13); no runbooks. | Update the README to the v2 architecture, add an ops docs folder with ADRs and runbooks, and update docs in the same change as code. |
| SEC01-BP01 | Security | Partially Implemented | Medium | Account and Region pinned (infra/bin/firstsignal.ts:26) and asserted (scripts/assert-naomi.ps1:4-11), but Before and After stages share one account (scripts/deploy.ps1:6); no Organizations. | Move production into a dedicated account under AWS Organizations with SCPs; keep dev/test and surge testing in separate accounts. |
| SEC01-BP02 | Security | Not Implemented | Medium | Still no documented control objectives or compliance mapping for GPS, medical and contact data; Security Hub unavailable (SubscriptionRequired); no Config conformance packs codified. | Define control objectives for location and health data, map each to a technical control, and validate them with Config conformance packs. |
| SEC01-BP03 | Security | Cannot Determine |  | Team threat-intelligence practice not observable in repo or account; GuardDuty and Security Hub still unavailable, so no AWS-sourced findings are consumed. | Subscribe to AWS Security Bulletins and npm/PyPI advisories; assign an owner to review them on a fixed cadence. |
| SEC01-BP04 | Security | Implemented |  | Fully managed serverless: API Gateway service integrations, DynamoDB, EventBridge Pipes, SQS, Lambda, Scheduler, CloudFront, Bedrock (infra/lib/firstsignal-stack.ts:55-298); no EC2 or self-managed software. | — |
| SEC01-BP05 | Security | Partially Implemented | Medium | CDK codifies BPA, enforceSSL (S3 and SQS), OAC and security headers (stack:79-80,154-165,415-417); synth Aspects FS-01..04 cover reliability only; 0 CloudTrail trails, no cdk-nag. | Add cdk-nag (AwsSolutions) security rules to the synth Aspects and deploy an account baseline (CloudTrail, Config, IAM Access Analyzer) as code. |
| SEC01-BP06 | Security | Not Implemented | Medium | No threat model in repo; prompt injection is now red-teamed (tools/surge/injection.py), but intake flooding, keyword-lane gaming and responder takeover remain unmodelled. | Run a STRIDE threat model (e.g., Threat Composer) covering intake abuse, lane gaming, prompt injection and responder takeover; track mitigations in the backlog. |
| SEC01-BP07 | Security | Partially Implemented | Low | Newer features adopted after review: Bedrock Guardrails prompt-attack filter (stack:140-146), CloudFront managed security headers (stack:417). Not adopted: Cognito threat protection, Bedrock invocation logging; no cadence. | Set a quarterly security-feature review; evaluate Cognito threat protection, Guardrails sensitive-information filters and Inspector Lambda scanning next. |
| SEC02-BP01 | Security | Partially Implemented | Medium | Principals distinct: anonymous citizens, Cognito responders (stack:129-137), per-service roles (Pipes, Scheduler, API-to-DynamoDB). Responder authentication still weak: MFA OFF, password-only USER_PASSWORD_AUTH (stack:136). | Require MFA (TOTP or passkeys) for responders, move to SRP or managed login with PKCE, and document the principal inventory and lifecycle. |
| SEC02-BP02 | Security | Partially Implemented | Medium | Lambdas, Pipes, Scheduler and API Gateway use role STS credentials; Location map key still noExpiry:true (stack:115); deployer is an IAM user with long-lived AdministratorAccess keys (live). | Give the map key an expiry and rotate it; deploy with IAM Identity Center or aws login short-term credentials instead of access keys. |
| SEC02-BP03 | Security | Partially Implemented | Medium | VAPID private key still a plaintext WristNotifier env var (stack:288), hence in the CloudFormation template; local sources infra/.vapid.json and infra/.demo-users.local are git-ignored (infra/.gitignore:4, .gitignore:8). | Store the VAPID private key in Secrets Manager (KMS-encrypted), grant WristNotifier read access, fetch it at cold start, and rotate the exposed key. |
| SEC02-BP04 | Security | Partially Implemented | Low | Responders use one Cognito user pool with self sign-up disabled (stack:129-134); services use IAM roles. No federation to an agency IdP; deployer is a local IAM user. | Federate the user pool with responder agencies' IdP (SAML or OIDC) and use IAM Identity Center for human AWS access. |
| SEC02-BP05 | Security | Not Implemented | Medium | No rotation for any credential: map key never expires (stack:115), static VAPID keypair from a local file (infra/bin/firstsignal.ts:14-17), long-lived deployer keys; no credential audit. | Automate rotation: map key expiry with scheduled re-issue, VAPID rotation via Secrets Manager, and periodic IAM credential reports for deployer keys. |
| SEC03-BP01 | Security | Partially Implemented | Low | Improved: InvokeModel scoped to Nova ARNs (stack:203-206,225), ApplyGuardrail to guardrail ARN (226), API role PutItem/GetItem only (332). Still broad: worker Media read/write (223), ReportsApi table read/write (256). | Restrict worker S3 access to uploads/ read and replies/ write prefixes; grant ReportsApi only Query, GetItem and UpdateItem on the table and index. |
| SEC03-BP02 | Security | Partially Implemented | Low | Authorization centralized in the Cognito authorizer (stack:326-327,384-387) but coarse: the custom team attribute (stack:132) is never evaluated; any responder reads and PATCHes every report (reports_api.py:48-70). | Define an authorization model (team, role) and enforce it via Cognito groups or Amazon Verified Permissions, separating viewer and dispatcher rights. |
| SEC03-BP03 | Security | Partially Implemented | Low | Buckets BLOCK_ALL with OAC (stack:79,410,415,422). Intentionally public: POST /reports, GET status, POST /uploads (stack:368,389,404), map key in config.json (440). No IAM Access Analyzer evidenced. | Enable IAM Access Analyzer (external and unused access); document the intentional public endpoints and re-review them every release. |
| SEC03-BP04 | Security | Not Applicable |  | Single account with no AWS Organizations and no cross-account resource sharing (RAM, cross-account roles or bucket policies) in the stack. | — |
| SEC03-BP05 | Security | Not Applicable |  | No third-party AWS account access; external sharing limited to time-bound presigned URLs (common.py:68-71, uploads.py:22-23) and encrypted Web Push payloads. | — |
| SEC04-BP01 | Security | Partially Implemented | Medium | Improved: API JSON access logs (stack:301-309), X-Ray, 30-day Lambda log retention (190,281). Still 0 CloudTrail trails; no CloudFront, S3 data-event or Bedrock invocation logging. | Create a multi-Region CloudTrail trail with S3 data events for Media, and enable CloudFront standard logs and Bedrock model invocation logging. |
| SEC04-BP02 | Security | Partially Implemented | Medium | Six alarms and an ops dashboard (stack:449-493), but operational only: no security alarms (sign-in failures, 4XX spikes); OpsAlarms has 0 confirmed subscriptions; GuardDuty, Security Hub unavailable. | Add alarms on API 4XX and request-rate spikes and Cognito sign-in failures; supply opsEmail and confirm an on-call subscription. |
| SEC05-BP01 | Security | Implemented |  | Public tier is managed endpoints only: CloudFront with OAC to private S3 (stack:413-429) and API Gateway; Lambdas in the AWS-managed VPC; data stores reachable only via IAM. | — |
| SEC05-BP02 | Security | Not Applicable |  | No customer VPC, subnets or security groups; component paths are IAM-authorized service integrations, Pipes and CDK-scoped invoke permissions (stack:167-185,331-332). | — |
| SEC05-BP03 | Security | Not Implemented | High | 0 WAF web ACLs; only stage throttling (stack:311-313) and schema validation (364). Floods above 500 rps throttle real citizens; keyword routing (put-report.vm:11-12) lets attackers fill the critical lane. | Attach AWS WAF (per-IP rate-based rules, Bot Control, IP reputation) to API Gateway and CloudFront; add CAPTCHA or challenge on public intake routes. |
| SEC05-BP04 | Security | Not Implemented | Medium | Throttling limits are codified (stack:311-313), but no automated protection: no WAF managed rule groups, Firewall Manager, Shield Advanced or threat-feed IP blocking. | Define WAF web ACLs with AWS Managed Rules in CDK so protection deploys with the stack; automate IP-set updates from threat feeds. |
| SEC06-BP01 | Security | Not Implemented | Medium | No Inspector Lambda scanning, dependency audit or Dependabot (no .github); caret ranges persist (services/notifier/package.json:14, infra/package.json:14-21). | Enable Amazon Inspector Lambda code and dependency scanning; add npm audit and pip-audit to the deploy path and review dependency upgrades. |
| SEC06-BP02 | Security | Implemented |  | AWS-managed, AWS-patched Lambda runtimes python3.13 and nodejs22.x on arm64 (stack:192-193,276-277); no custom images or AMIs. | — |
| SEC06-BP03 | Security | Implemented |  | Lambda-only compute with no SSH, instances or interactive shells; all infrastructure is defined in CDK (infra/lib/firstsignal-stack.ts). | — |
| SEC06-BP04 | Security | Partially Implemented | Low | Notifier bundled from a lockfile (stack:275) and npm ci installs (README.md:54), but no Lambda code-signing config or artifact signing (stack:189-291). | Configure AWS Signer with a Lambda CodeSigningConfig and build signed artifacts in an automated pipeline. |
| SEC06-BP05 | Security | Partially Implemented | Low | AWS patches managed Lambda runtimes automatically; nothing else automated: GuardDuty Lambda Protection unavailable, no Inspector, no automated dependency updates. | Enable Inspector and GuardDuty Lambda Protection once the account subscription allows; automate dependency-update pull requests. |
| SEC07-BP01 | Security | Not Implemented | Medium | No classification scheme for stored GPS, free text, transcripts, contact details, photos and voice (put-report.vm:28-35); no data classification document or classification tags. | Classify report fields (e.g., GPS, medical and contact as Restricted) and tag the Reports table and Media bucket so classification drives controls. |
| SEC07-BP02 | Security | Partially Implemented | Medium | Public status lookup now projects only non-personal fields (get-status.vm:5), but every responder sees all reports (reports_api.py:41-56), 3600 s presigned media (common.py:68), plaintext contact (put-report.vm:34). | Tie controls to classification: restrict detail and media access by team or role, shorten presigned lifetimes, and mask contact data where not needed. |
| SEC07-BP03 | Security | Not Implemented | Low | No automated sensitive-data discovery: no Macie on Media; the guardrail has only a PROMPT_ATTACK filter, no sensitive-information filters (stack:145); Comprehend unavailable. | Enable Amazon Macie on the Media bucket and add Bedrock Guardrails sensitive-information filters to flag reports containing personal data. |
| SEC07-BP04 | Security | Partially Implemented | Medium | Added: replies/ and transcripts/ expire at 30 days, noncurrent versions at 30 days (stack:83-87), 30-day log retention. Missing: Reports TTL, uploads/ photo and voice expiry, documented retention policy. | Define retention per data class: DynamoDB TTL on reports, uploads/ lifecycle expiry, and isolated AWS Backup copies with Vault Lock for records kept. |
| SEC08-BP01 | Security | Partially Implemented | Low | No key material handled by the workload, but no customer-managed KMS keys: DynamoDB AWS-owned key, Media SSE-S3, SNS topics and log groups without KMS (stack:55-96). | Use customer-managed KMS keys for Reports, Media and the P1 topic, with key policies limited to workload roles and CloudTrail-audited usage. |
| SEC08-BP02 | Security | Partially Implemented | Low | DynamoDB, S3, SQS and Lambda env encrypted by service defaults; P1Alerts topic (stack:93), carrying location and summary (worker.py:187-190), still has no server-side encryption. | Enable SSE-KMS on the P1Alerts and OpsAlarms topics and add a synth Aspect or cdk-nag check that enforces encryption at rest. |
| SEC08-BP03 | Security | Partially Implemented | Medium | Added: PITR on both tables, deletion protection and RETAIN on Reports (stack:59-61,74), Media versioning (81), FS-03 enforces PITR. Gaps: Media DESTROY plus autoDeleteObjects (88-89), 0 Backup plans. | Set RETAIN and remove autoDeleteObjects on Media, add AWS Backup plans with Vault Lock, and add Config rules for encryption drift. |
| SEC08-BP04 | Security | Partially Implemented | Low | Request model now restricts photoKey and audioKey to uploads/ (or scenario/) prefixes (stack:354-355); buckets private. Remaining: no per-team scoping, 1-hour presigned GETs (common.py:68). | Scope responder reads by team and cut presigned GET expiry to minutes; keep key-prefix validation in the request model. |
| SEC09-BP01 | Security | Implemented |  | TLS certificates are AWS-managed and auto-renewed (default `*.cloudfront.net` and execute-api endpoints); no private keys or custom certificates are handled. | — |
| SEC09-BP02 | Security | Partially Implemented | Low | enforceSSL on buckets and all queues (stack:80,154-165,294,410), REDIRECT_TO_HTTPS and HSTS via SECURITY_HEADERS (416-417). Gap: default CloudFront certificate allows TLSv1 minimum. | Use a custom domain with an ACM certificate and the TLSv1.2_2021 security policy on CloudFront. |
| SEC09-BP03 | Security | Partially Implemented | Medium | Responder routes use the Cognito authorizer (stack:384-387,405-406); AWS calls SigV4; pushes VAPID-signed. POST /reports, GET status and POST /uploads accept any unauthenticated caller (368,389,404). | Issue short-lived anonymous intake credentials (e.g., Cognito identity pool guest access) and add WAF CAPTCHA or challenge on the public routes. |
| SEC10-BP01 | Security | Cannot Determine |  | No incident contacts or roles documented; account security alternate contact not in evidence; OpsAlarms topic has 0 confirmed subscriptions (no opsEmail supplied). | Set the account security alternate contact, name an incident owner and escalation path, and record AWS Support and legal contacts. |
| SEC10-BP02 | Security | Not Implemented | Medium | No incident management plan in the repository (review/ holds only the WA report and DECISION.md); no CloudTrail trail to support investigations. | Write an incident response plan covering data exposure, intake abuse and responder compromise, with roles, communications and evidence preservation. |
| SEC10-BP03 | Security | Not Implemented | Medium | No security playbooks for leaked VAPID key, report flooding, compromised responder account, abused map key or injection hijack; REVIEW hold (worker.py:131-137) is automated containment only. | Write playbooks for those scenarios (revoke Cognito tokens, rotate VAPID and map keys, apply WAF blocks, review held reports) and keep them with the repo. |
| SEC10-BP04 | Security | Not Implemented | Low | Prompt-injection red team (tools/surge/injection.py) tests a control, not the response process; no security tabletop exercises or game days are evidenced. | Run a tabletop exercise per playbook, then a game day (e.g., a simulated report flood or credential leak) before production use. |
| SEC10-BP05 | Security | Not Implemented | Low | No post-incident review framework or template; the review-to-DECISION.md loop is architectural learning, not security incident learning. | Adopt a blameless post-incident review template that tracks root causes and security actions to closure. |
| SEC11-BP01 | Security | Cannot Determine |  | Security ownership and application-security training are organizational practices not observable in the repo or account. | Name a security owner for the workload and train developers on secure coding and the OWASP Top 10 for LLM applications. |
| SEC11-BP02 | Security | Partially Implemented | Medium | Improved: schema validation (stack:334-364), prompt-attack guardrail, spotlighting (triage.py:59-64), flagged photos withheld (worker.py:102). Gaps: 1 of 12 injections still hijacks (Vietnamese); unbounded upload size (uploads.py:22-23). | Add multilingual injection cases to guardrail tuning and tests, use presigned POST with content-length-range, and cross-check model priority against rules-based triage. |
| SEC11-BP03 | Security | Partially Implemented | Medium | Synth-time Aspects FS-01..04 fail every deploy on regressions (guardrails/index.ts:26-58); scripted injection red team exists. No unit tests (infra/package.json:7 placeholder), SAST, dependency scanning or CI. | Add unit tests, SAST (e.g., Semgrep or Bandit), dependency scanning and cdk-nag, and run them with the injection suite automatically before every deploy. |
| SEC11-BP04 | Security | Partially Implemented | Low | Scripted prompt-injection red team run against v1 and v2 (evidence/*/injection/*.json: 3, then 1 of 12 hijacked). No penetration test of the API, uploads or Cognito sign-in. | Before handling real reports, run an authorised penetration test of the intake API, uploads, Cognito sign-in and responder console; repeat each release. |
| SEC11-BP05 | Security | Cannot Determine |  | Three commits directly on master (82539e7, f09abac, d7b9e54); no pull-request workflow, branch protection or .github directory, so review practice cannot be verified. | Require peer review through pull requests with branch protection, with security-focused review of IAM and CDK changes. |
| SEC11-BP06 | Security | Not Implemented | Low | Dependencies still pulled straight from the public npm registry (npm ci, README.md:54); no CodeArtifact or curated mirror. | Proxy npm and PyPI through AWS CodeArtifact with an upstream allow-list, and pin approved versions. |
| SEC11-BP07 | Security | Partially Implemented | Medium | CDK deploy with account assertion and synth guardrails, but by hand from a laptop with --require-approval never and optional --hotswap-fallback (scripts/deploy.ps1:12,24-25); no pipeline or staging. | Move deploys to a CI/CD pipeline with least-privilege roles, security approval of cdk diff, and a staging stage; drop hotswap for shared stages. |
| SEC11-BP08 | Security | Not Applicable |  | No CI/CD pipeline exists (no .github, no CodePipeline); deployment-path security is assessed under SEC11-BP07. | — |
| REL01-BP01 | Reliability | Partially Implemented | Medium | Quotas now designed around: 10-concurrency note (firstsignal-stack.ts:367), lane budgets 4/2 (235-236), Lambda increase deliberately not requested (DECISION.md); still no documented quota inventory or demand sizing. | Document per-dependency quotas (Lambda concurrency, Bedrock RPM/TPM, Polly, Rekognition, API Gateway) against Harvey-scale demand; request the Lambda concurrency increase once the v1/v2 comparison ends. |
| REL01-BP02 | Reliability | Not Implemented | Medium | Still one account and Region pinned (infra/bin/firstsignal.ts:26); no Service Quotas tracking per account/Region; any staging, DR or new prod account/Region would start at default quotas. | Track quotas per account and Region with Service Quotas; replicate Lambda concurrency and Bedrock increases to every future prod, staging or DR account/Region before use. |
| REL01-BP03 | Reliability | Implemented |  | Storage-first accept: API Gateway→DynamoDB PutItem (firstsignal-stack.ts:368-383), Streams→Pipes→SQS lanes, worker MaximumConcurrency 4/2 under 10-limit; surge: 0/1,200 lost, 0 Lambda throttles, 169 Bedrock throttles absorbed. | — |
| REL01-BP04 | Reliability | Partially Implemented | Medium | BedrockThrottling alarm (firstsignal-stack.ts:475) and dashboard concurrency/throttle widgets (487-488) exist, but no quota-utilization alarms (account ConcurrentExecutions vs 10 limit) and OpsAlarms has 0 confirmed subscriptions. | Alarm on Service Quotas usage (Lambda ConcurrentExecutions, Bedrock RPM/TPM) at 70-80% of quota; subscribe a confirmed on-call endpoint to OpsAlarms (deploy with opsEmail). |
| REL01-BP05 | Reliability | Not Implemented | Medium | No quota automation: no Quota Monitor or Service Quotas request templates; quotas absent from the CDK app, guardrails and scripts/deploy.ps1. | Deploy Quota Monitor for AWS or Service Quotas request templates to track utilization and automate increase requests; add a quota check to the deploy runbook. |
| REL01-BP06 | Reliability | Not Implemented | High | Peak lambdaMaxConcurrent 9 vs accountConcurrencyLimit 10 (after-harvey-2/cloudwatch/numbers.json); 169 Bedrock throttles; no headroom or failover capacity; increase deliberately deferred (DECISION.md). | Size quotas so Harvey-scale peak uses under 50%: raise Lambda concurrency and Bedrock RPM (or provisioned throughput); mirror quotas in any failover Region. |
| REL02-BP01 | Reliability | Partially Implemented | Medium | CloudFront (firstsignal-stack.ts:413-429) and regional API Gateway with stage throttling (302-320) are managed HA endpoints with Shield Standard; still 0 WAF web ACLs; no Route 53 health-checked domain. | Attach AWS WAF (rate-based plus managed rules) to CloudFront and API Gateway; add a Route 53 custom domain with health checks to enable failover. |
| REL02-BP02 | Reliability | Not Applicable |  | No VPC, private networks or on-premises connectivity; workload uses only serverless managed services (infra/lib/firstsignal-stack.ts). | — |
| REL03-BP01 | Reliability | Implemented |  | Accept/persist (API Gateway→DynamoDB) is segmented from async triage (Pipes→SQS lanes→TriageWorker), routing (EventBridge→WristNotifier) and re-triage (Scheduler), each scaling and failing independently (firstsignal-stack.ts:165-298). | — |
| REL03-BP02 | Reliability | Implemented |  | One function per business capability: triage worker, retriage, reports API, uploads, sitrep, push subscribe, wrist notifier (firstsignal-stack.ts:208-291; services/py/*.py; services/notifier/index.mjs). | — |
| REL03-BP03 | Reliability | Partially Implemented | Low | POST /reports now enforced by CitizenReport JSON-schema model plus body validator (firstsignal-stack.ts:334-383); no published OpenAPI spec or versioning; /uploads, PATCH and /push lack models. | Export and publish the OpenAPI definition; add request models/validators to /uploads, PATCH /reports/{id} and /push/subscribe; version the API. |
| REL04-BP01 | Reliability | Partially Implemented | Medium | Design is accept-then-process (worker.py:1-10) and Bedrock errors are classified (worker.py:43-44), but no documented hard/soft dependency inventory; Rekognition and Polly remain implicit hard dependencies (worker.py:100-101,142-146). | Document each dependency (Bedrock, Rekognition, Polly, Location, Comprehend/Translate, SNS) as hard or soft with its failure behavior and fallback; review it with each architecture change. |
| REL04-BP02 | Reliability | Implemented |  | DynamoDB Streams→EventBridge Pipes→SQS lanes with DLQs (firstsignal-stack.ts:153-185), EventBridge→notifier with DLQ (294-298); surge: 0/1,200 lost, accept p95 0.72 s independent of triage. | — |
| REL04-BP03 | Reliability | Partially Implemented | Low | Worker drains at fixed per-lane concurrency regardless of intake; console polls every 4 s (Console.tsx:19,118) a GSI Query capped at 3,000 items (reports_api.py:30-38), but never sends since. | Send since cursors (or serve a periodically materialized snapshot) so each console poll does fixed-size work; keep fixed worker concurrency as constant-work consumers. |
| REL04-BP04 | Reliability | Implemented |  | PutItem conditional attribute_not_exists on clientReportId (put-report.vm:16-18), duplicate returns 202 (put-report-response.vm:6-7); worker update conditional on open status (worker.py:170-176); surge: 0 duplicates, 0 stored-but-told-failed. | — |
| REL05-BP01 | Reliability | Partially Implemented | Medium | Bedrock degrades Nova Lite→Nova Micro→rules PROVISIONAL (worker.py:114-127); geocode and guardrail soft; but uncaught Rekognition and Polly errors (worker.py:100-101,142-146) fail the item before triage is saved. | Wrap Rekognition, S3 and Polly calls so failures degrade (triage without photo labels, text-only reply) instead of failing the item; save triage before optional enrichments. |
| REL05-BP02 | Reliability | Partially Implemented | Medium | Stage throttling 300/600 rps and POST /reports 500/1000 (firstsignal-stack.ts:311-313), worker MaximumConcurrency 4/2 (235-236); no WAF per-IP rate rules; keyword lane routing (put-report.vm:11-12) lets floods occupy the critical lane. | Add WAF rate-based per-IP rules on CloudFront and API Gateway; bound critical-lane admissions per source so keyword floods cannot starve genuine life-threat reports. |
| REL05-BP03 | Reliability | Partially Implemented | Low | Bounded retries: botocore standard 5 (worker.py:34), Bedrock adaptive 4 (triage.py:9-11), SQS maxReceiveCount 5; 1 attempt per citizen. But retriage re-queues failing RECEIVED reports every 2 min for 6 h (retriage.py:22-37). | Track re-triage attempts per report and stop after N, sending to DLQ; add jitter and backoff to citizen status polling (Report.tsx:362). |
| REL05-BP04 | Reliability | Partially Implemented | Low | Request validator rejects bad input at the edge (firstsignal-stack.ts:364,380), DynamoDB errors return fast 503 (376), Transcribe polling removed; lane queues unbounded in depth, no stale-work shedding beyond age alarms. | Define maximum backlog per lane; when exceeded, defer enrichments (photo, audio) and degrade standard lane to rules triage rather than letting queues grow unbounded. |
| REL05-BP05 | Reliability | Partially Implemented | Medium | Bedrock read/connect timeouts set (triage.py:9-11; guard.py:9; language.py:17), but 4×30 s attempts per model can exceed the 90 s worker timeout (firstsignal-stack.ts:210); Polly, Rekognition, sitrep and web fetch (api.ts:153) use defaults. | Budget timeouts so all retries across both models fit within the 90 s worker timeout; set explicit timeouts for Polly, Rekognition, DynamoDB and sitrep Bedrock; add AbortController to fetch. |
| REL05-BP06 | Reliability | Implemented |  | All compute is stateless Lambda; state lives in DynamoDB, S3 and SQS (firstsignal-stack.ts:55-90,153-164); only per-container availability caches (language.py:27). | — |
| REL05-BP07 | Reliability | Partially Implemented | Medium | Levers are deploy-time env vars only (models, BEDROCK_MAX_ATTEMPTS: firstsignal-stack.ts:214-219) plus automatic rules fallback; no runtime flags for skipping photo/Polly/translation, rules-only triage or lane concurrency; no lever runbook. | Add AppConfig or DynamoDB feature flags for rules-only triage, skipping Rekognition/Polly/translation and pausing sitrep; document levers and triggers in a runbook. |
| REL06-BP01 | Reliability | Partially Implemented | Low | X-Ray Active on all 7 Lambdas and API stage, JSON access logs, EMF metrics, 30-day retention (firstsignal-stack.ts:190-197,301-309; worker.py:201-209); still no CloudTrail, CloudFront logs or Bedrock invocation logging. | Enable a CloudTrail trail, CloudFront standard logs and Bedrock model invocation logging; emit structured logs from all functions, not only the worker. |
| REL06-BP02 | Reliability | Partially Implemented | Low | EMF Triaged/TimeToTriage/WorkerLatency and ops dashboard (worker.py:201-209; firstsignal-stack.ts:477-493); but Lane dimension derives from the toggle, not the actual lane (worker.py:208), and P1-routed ratio stays offline (reconcile.py:107). | Set the Lane dimension from the stored lane attribute; add intake-success and P1-routed-ratio metrics (metric filters or EMF) to the dashboard. |
| REL06-BP03 | Reliability | Partially Implemented | High | Six alarms with SNS alarm/OK actions to OpsAlarms (firstsignal-stack.ts:449-475), but OpsAlarms has 0 confirmed subscriptions (no opsEmail, line 96), so breaches notify nobody. | Make opsEmail (or a ChatOps/pager endpoint) mandatory at synth and confirm the subscription; test alarm delivery end to end during each surge run. |
| REL06-BP04 | Reliability | Not Implemented | Medium | Alarms only notify SNS (firstsignal-stack.ts:454-455); no EventBridge, Lambda or SSM Automation responses. Self-healing (fallback, retriage) is built in, not alarm-driven. | Wire ReportsInDLQ and CriticalLaneWaiting alarms to automated actions (DLQ redrive, rules-only triage flag, lane concurrency increase) plus human escalation. |
| REL06-BP05 | Reliability | Partially Implemented | Low | JSON API access logs (firstsignal-stack.ts:301-309), structured worker error/EMF logs (worker.py:60-61,203-209), 30-day retention; other functions log plain text (index.mjs:62); no saved Logs Insights queries. | Adopt structured JSON logging with reportId in every function; save Logs Insights queries for failed triage, DLQ arrivals and push failures. |
| REL06-BP06 | Reliability | Not Implemented | Low | No monitoring review process or cadence; alarm thresholds (firstsignal-stack.ts:470-475) and dashboard were set once, with no review artifacts. | Review metrics, alarms and dashboards against SLOs after each surge run, incident and quarter; record changes. |
| REL06-BP07 | Reliability | Partially Implemented | Low | X-Ray Active on Lambdas and API stage (firstsignal-stack.ts:197,280,307), but traces break at DynamoDB Streams→Pipes→SQS, and worker logs/EMF omit reportId (worker.py:60-61,203-209). | Annotate traces and all logs with reportId (Powertools Tracer/Logger) so accept, triage and notify can be stitched across the asynchronous hops. |
| REL07-BP01 | Reliability | Partially Implemented | Medium | Lambda, DynamoDB on-demand, SQS and Pipes scale automatically, but triage is capped at 4+2 workers (firstsignal-stack.ts:235-236) under a 10-concurrency account limit (peak 9) and Bedrock RPM. | Raise account concurrency and Bedrock quotas, then scale lane MaximumConcurrency with queue depth; reserve capacity so scaling is governed rather than quota-capped. |
| REL07-BP02 | Reliability | Implemented |  | Fully managed serverless (Lambda, DynamoDB, SQS, Pipes, API Gateway, S3, CloudFront); AWS replaces impaired execution environments and capacity automatically; no self-managed servers. | — |
| REL07-BP03 | Reliability | Partially Implemented | Medium | Queues absorb spikes and Lambda scales to lane budgets, but no provisioned concurrency or Bedrock provisioned throughput; standard-lane time-to-triage p95 212.7 s (after-harvey-2/results.json). | Pre-arrange disaster capacity: quota increases, Bedrock provisioned throughput or additional model quota for the critical lane, scaled on lane age and depth. |
| REL07-BP04 | Reliability | Implemented |  | Surge Lab re-run on v2 (tools/surge/surge.py): 1,200 citizens in 120 s with re-taps, reconciled against DynamoDB (evidence/after/surge/after-harvey-1, after-harvey-2). | — |
| REL08-BP01 | Reliability | Partially Implemented | Medium | Scripted deploy unchanged (scripts/deploy.ps1) plus README steps; no rollback, incident, DLQ-redrive or surge-response runbooks in the repo. | Write versioned runbooks for deploy, rollback, DLQ redrive, quota increase and surge response alongside the code. |
| REL08-BP02 | Reliability | Not Implemented | High | Still no unit or API tests; scripts/deploy.ps1:25 deploys to the only stage with --require-approval never; CDK guardrails (guardrails/index.ts) check structure, not behavior (e.g., VTL templates). | Add unit tests (worker, fallback, VTL rendering) and API functional tests for POST /reports and status, run before deploy; block deployment on failure. |
| REL08-BP03 | Reliability | Partially Implemented | Medium | CDK Aspects FS-01..FS-03 fail synth on resilience regressions (guardrails/index.ts:27-50; verified via demoRegression); Surge Lab remains manual and no dependency-fault tests gate deployment. | Run a short surge plus simulated Bedrock throttling and Polly/Rekognition failure test in a pre-prod stage as a deployment gate. |
| REL08-BP04 | Reliability | Partially Implemented | Medium | CDK deploys new assets, but Lambdas update $LATEST in place (no versions, aliases or canary); deploy.ps1:24 still offers --hotswap-fallback bypassing CloudFormation. | Publish Lambda versions with aliases and CodeDeploy canary/linear shifting with alarm rollback; restrict hotswap to dev stages. |
| REL08-BP05 | Reliability | Partially Implemented | Medium | deploy.ps1 automates build and cdk deploy with synth-time guardrails, but runs manually from a workstation; no CI/CD pipeline, staging environment or approval stages. | Create a pipeline (CodePipeline or GitHub Actions with OIDC) promoting through staging to prod with tests, guardrails and alarm-based rollback. |
| REL09-BP01 | Reliability | Partially Implemented | Medium | Reports PITR, deletion protection, RETAIN (firstsignal-stack.ts:55-62); PushSubscriptions PITR but DESTROY (70-76); Media versioned yet DESTROY with autoDeleteObjects (78-90); no AWS Backup plan. | Set RETAIN and disable autoDeleteObjects on Media; include both tables and the Media bucket in an AWS Backup plan aligned to defined RPOs. |
| REL09-BP02 | Reliability | Partially Implemented | Medium | PITR backups exist, encrypted with the tables' default AWS-owned keys; no Backup vault, customer-managed KMS key or vault access policy; admin IAM user keys can restore or disable. | Use an AWS Backup vault encrypted with a customer-managed KMS key and a restrictive vault access policy; restrict restore/PITR changes to a break-glass role. |
| REL09-BP03 | Reliability | Partially Implemented | Medium | Continuous PITR on both tables (firstsignal-stack.ts:59,74) and S3 versioning (81) are automatic; no AWS Backup plan, no scheduled snapshots and no RPO-informed schedule. | Define in CDK an AWS Backup plan (continuous plus daily) for both tables and the Media bucket, with retention set from defined RPOs. |
| REL09-BP04 | Reliability | Not Implemented | Medium | No PITR restore tests or recovery procedures; restored-data validation never exercised. | Schedule AWS Backup restore testing (or scripted PITR restores) and validate restored report data against expected item counts. |
| REL09-BP05 | Reliability | Not Implemented | Medium | Single account; no logically air-gapped vault, Vault Lock or cross-account copy; deletion protection on Reports only; long-lived admin keys could disable PITR and delete data. | Copy backups to a logically air-gapped vault or separate account protected with Vault Lock (compliance mode). |
| REL10-BP01 | Reliability | Partially Implemented | High | Regional services are multi-AZ and Bedrock uses US cross-Region inference profiles (firstsignal-stack.ts:214-216), but the life-safety workload is single-Region (infra/bin/firstsignal.ts:26). | Define resilience targets; plan multi-Region active/passive intake (DynamoDB global tables, S3 replication, Route 53 failover) when SLOs require it. |
| REL10-BP02 | Reliability | Not Applicable |  | No single-AZ components: Lambda, DynamoDB, SQS, Pipes, S3, API Gateway, Cognito, Location and SNS are regional multi-AZ services by default. | — |
| REL10-BP03 | Reliability | Partially Implemented | Medium | Critical/standard lanes with separate queues, DLQs and budgets 4/2 (firstsignal-stack.ts:153-164,235-236); no Lambda on accept; no reserved concurrency, so ReportsApi and notifier share the 10-slot pool. | Reserve concurrency for ReportsApi and WristNotifier and cap Sitrep and Retriage, so triage load cannot throttle responder access or alerts. |
| REL11-BP01 | Reliability | Partially Implemented | Medium | Alarms detect lane age, DLQ depth, intake 5XX, worker errors and Bedrock throttling (firstsignal-stack.ts:470-475); no synthetic canary on POST /reports; no notifier, Pipes-failure or unrouted-P1 alarms. | Add a CloudWatch Synthetics canary on POST /reports and status, plus alarms on WristNotifier errors, pipe failures and unassigned P1 reports. |
| REL11-BP02 | Reliability | Partially Implemented | Medium | Triage fails over Nova Lite→Nova Micro (separate quota)→rules (worker.py:114-127) with US cross-Region inference profiles; no CloudFront origin failover or Region failover for intake and storage. | Add a CloudFront origin group for the site; plan DR-Region failover for intake (DynamoDB global table, Route 53 health checks). |
| REL11-BP03 | Reliability | Partially Implemented | High | SQS redrive/DLQs, partial batch failures and 2-minute retriage heal triage (retriage.py:20-39); but geofence/SNS run after the conditional update (worker.py:183-190), so retries skip them; 27 of 230 P1 never assigned (after-harvey-2/results.json). | Make routing a separate idempotent step (outbox or stream on TRIAGED) and add a reconciler that re-routes unassigned P1/P2 to a default duty team. |
| REL11-BP04 | Reliability | Partially Implemented | Low | Request and automatic recovery paths use data-plane APIs (PutItem, Converse, Query, SendMessage); manual levers still need cdk deploy, Lambda configuration edits or quota requests (control plane). | Keep runtime levers in data-plane stores (AppConfig or DynamoDB flags) and pre-provision capacity so recovery avoids CloudFormation and quota requests. |
| REL11-BP05 | Reliability | Partially Implemented | Low | Accept path behaved identically under surge (100% first-try 202, p95 0.72 s); but rules-mode P1s skip SNS alerts (worker.py:186) and peak concurrency 9/10 leaves the console exposed to throttling. | Send P1 alerts in degraded mode too (flagged provisional), and reserve capacity so responder paths behave the same under surge and impairment. |
| REL11-BP06 | Reliability | Partially Implemented | High | Alarm notifications target OpsAlarms with 0 confirmed subscriptions; no AWS Health notifications; citizens get 202 plus status polling, saved-report messaging and a 911 link (Report.tsx:156-157,394-399). | Subscribe on-call to OpsAlarms and AWS Health events via SNS/ChatOps; show citizens a degraded-mode banner when lanes back up. |
| REL11-BP07 | Reliability | Not Implemented | Medium | No availability target, SLO or SLA documented; implicit targets only in alarm thresholds (firstsignal-stack.ts:470-471); architecture validated at design load: 0/1,200 lost, critical p95 62.1 s. | Define SLOs (e.g., 99.9% of reports durably accepted within 2 s; critical triaged within 2 minutes at 10× baseline) and design and test against them. |
| REL12-BP01 | Reliability | Not Implemented | Medium | No playbooks for DLQ arrivals, lane backlog, Bedrock throttling or unrouted P1 reports; alarm descriptions (firstsignal-stack.ts:470-475) are the only guidance. | Write playbooks per alarm (ReportsInDLQ, CriticalLaneWaiting, BedrockThrottling, Intake5xx) with metrics, Logs Insights queries and DLQ redrive steps. |
| REL12-BP02 | Reliability | Partially Implemented | Low | v1 surge failure analysed into root causes and actions (review/DECISION.md) and verified by re-run (evidence/comparison/comparison.md); no formal post-incident (COE) process or action tracking. | Adopt a correction-of-error template (impact, timeline, five whys, actions, owners) for incidents and game days; track actions to closure. |
| REL12-BP03 | Reliability | Implemented |  | Harvey-scale test re-run on v2 (1,200 citizens/120 s) measured accept latency, loss, time-to-triage and recall (evidence/after/surge/after-harvey-2/results.json; evidence/comparison/comparison.md). | — |
| REL12-BP04 | Reliability | Not Implemented | Medium | No fault-injection experiments; FIS SubscriptionRequired; Surge Lab and injection red team exercise load and prompts, not dependency failures (Polly, Rekognition, DynamoDB, Pipes). | Inject dependency faults (Bedrock throttling, Polly/Rekognition errors, Lambda throttling) via FIS or code-level fault flags in a non-prod stage. |
| REL12-BP05 | Reliability | Not Implemented | Medium | No game days with responders or operators; surge runs are scripted with no exercised alarm response or procedures. | Run periodic disaster-surge game days with responders and on-call, exercising levers, alarms and playbooks. |
| REL13-BP01 | Reliability | Not Implemented | High | No RTO or RPO defined; PITR now bounds in-Region data loss, but no objectives exist for intake downtime or Regional loss. | Define RTO/RPO per component (e.g., intake RTO minutes, reports RPO seconds) and align backup and DR design to them. |
| REL13-BP02 | Reliability | Not Implemented | High | No DR strategy: single Region (infra/bin/firstsignal.ts:26), PITR in-Region only, no cross-Region replication or backup copy, Media bucket DESTROY (firstsignal-stack.ts:88-89). | Adopt a DR strategy matching objectives: backup-and-restore at minimum; pilot light with DynamoDB global tables and S3 replication for intake. |
| REL13-BP03 | Reliability | Not Implemented | Medium | No DR implementation exists to test; no restore or failover tests. | Once DR exists, test restore and failover regularly and record achieved RTO/RPO. |
| REL13-BP04 | Reliability | Not Implemented | Low | No DR site; --hotswap-fallback (scripts/deploy.ps1:24) can drift Lambda code from the template; CDK guardrails check synth output only, not deployed state; no drift detection evident. | Deploy any DR Region from the same CDK app; enable AWS Config and CloudFormation drift detection; avoid hotswap on deployed stages. |
| REL13-BP05 | Reliability | Partially Implemented | Medium | CDK can rebuild infrastructure, but env is pinned to us-east-1 (infra/bin/firstsignal.ts:26), with no automated data restore or failover; only in-Region self-healing (retriage.py). | Parameterize the Region in CDK, automate restore from backups and DNS failover (Route 53 health checks or ARC), and rehearse it. |
| PERF01-BP01 | Performance Efficiency | Partially Implemented | Medium | v2 accepts 1,200/1,200 at the Harvey-scale surge, but no documented targets; citizen status polling stops at 180 s (Report.tsx:362) while standard triage p95 is 212.7 s. | Agree throughput and time-to-triage targets with responders, size Lambda and Bedrock quotas to them, and align the client poll window with measured triage latency. |
| PERF01-BP02 | Performance Efficiency | Partially Implemented | Low | DECISION.md:25-34, 50-60 records persist-first and quota trade-offs, but not the measured cost: critical time-to-triage p50 rose 5.8→11.4 s and standard p95 reached 212.7 s. | Record the accepted triage-latency cost of persist-first and guardrail checks in an ADR, with a bound that triggers a quota increase or design change. |
| PERF01-BP03 | Performance Efficiency | Partially Implemented | Low | KPIs emitted continuously: TimeToTriage by lane and WorkerLatency via EMF (worker.py:201-209), graphed at p95 (firstsignal-stack.ts:489); targets implicit in alarms only; no accept or alert-latency KPI. | Document KPI targets per lane and emit accept-to-alert latency (alertedAtMs) and P1-routed ratio as metrics alongside TimeToTriage. |
| PERF01-BP04 | Performance Efficiency | Partially Implemented | Medium | Tolerances defined: lane age 120 s/900 s, Bedrock throttles 100/min, 5XX 5/min (firstsignal-stack.ts:470-475); but OpsAlarms has 0 confirmed subscribers; no TTT p95, API latency or Lambda-throttle alarms. | Confirm on-call subscribers, and add alarms on TimeToTriage p95 per lane, API Latency p95, and account-level Lambda Throttles and ConcurrentExecutions. |
| PERF02-BP01 | Performance Efficiency | Implemented |  | Accept and status paths use no compute (API Gateway→DynamoDB, firstsignal-stack.ts:368-403); triage runs on SQS-driven arm64 Lambda; the Transcribe-polling intake is excluded from the asset (firstsignal-stack.ts:188). | — |
| PERF02-BP02 | Performance Efficiency | Partially Implemented | Low | Active X-Ray (firstsignal-stack.ts:197) and EMF WorkerLatency (worker.py:201-209) added, worker concurrency graphed (488); no per-step dependency latency or SDK subsegments; Lambda Insights absent. | Patch boto3 with ADOT or the X-Ray SDK for per-dependency subsegments, emit per-step latency (Rekognition, guardrail, Bedrock), and enable Lambda Insights on the worker. |
| PERF02-BP03 | Performance Efficiency | Partially Implemented | Low | All Lambdas arm64 with per-function memory and timeouts (firstsignal-stack.ts:193-196, 210, 239, 277-279), but no measured tuning; ReportsApi and Sitrep keep the 1024 MB default. | Run AWS Lambda Power Tuning on the worker, ReportsApi and Sitrep, and set memory and timeouts from measured duration and cost. |
| PERF02-BP04 | Performance Efficiency | Partially Implemented | High | Intake absorbed the surge (0/1,200 lost, 0 throttles); triage capped at 4+2 concurrency (firstsignal-stack.ts:235-236), limit 10, Bedrock 200 RPM; critical max 217 s exceeds the 120 s alarm. | Raise Lambda concurrency and Bedrock RPM quotas to surge targets before disaster season, then scale critical-lane MaximumConcurrency with them; keep the standard lane bounded. |
| PERF02-BP05 | Performance Efficiency | Not Applicable |  | No self-managed compute; ML inference is consumed from managed Bedrock (Nova), Rekognition and Polly, so AWS manages accelerators (firstsignal-stack.ts:203-206, 228-233). | — |
| PERF03-BP01 | Performance Efficiency | Implemented |  | DynamoDB for reports and subscriptions, S3 for media, SQS lanes for work, and Location geofences for spatial routing (firstsignal-stack.ts:55-90, 99-102, 153-164). | — |
| PERF03-BP02 | Performance Efficiency | Partially Implemented | Low | On-demand, streams and byFeed GSI added (firstsignal-stack.ts:55-68), but the GSI partition key is the constant feed "all" (put-report.vm:20): one hot partition; projection ALL; no TTL. | Shard the feed key by day or team bucket, project only feed attributes into byFeed, add TTL for aged reports, and pre-warm throughput before disaster onset. |
| PERF03-BP03 | Performance Efficiency | Partially Implemented | Low | Unchanged: only default DynamoDB metrics; the ops dashboard (firstsignal-stack.ts:478-493) and surge snapshot (cw_snapshot.py:29-78) omit DynamoDB; no Contributor Insights on the hot byFeed key. | Add DynamoDB latency, consumed capacity and throttle metrics (table and GSI) to the dashboard and surge snapshot; enable Contributor Insights on Reports. |
| PERF03-BP04 | Performance Efficiency | Partially Implemented | Medium | Scans replaced by byFeed Queries (reports_api.py:26-45; sitrep.py:25; retriage.py:23-24), but the console never sends since (api.ts:166), re-reading up to 3,000 items every 4 s. | Send since cursors from the console for incremental polling, return paginated deltas, and project only listed attributes into the GSI. |
| PERF03-BP05 | Performance Efficiency | Partially Implemented | Medium | CloudFront caches static assets and replies/* audio (firstsignal-stack.ts:413-429); no data caching: every console poll re-queries 24 h of reports, and each citizen polls status every 2 s (Report.tsx:362). | Cache the shared responder feed for a few seconds (API Gateway stage cache or a materialized feed item) and back off citizen status polling. |
| PERF04-BP01 | Performance Efficiency | Partially Implemented | Medium | Unchanged: photos upload at full resolution with no client resize (Report.tsx:121) and are forwarded to Nova (worker.py:103); single 1.8 MB JS bundle with no code splitting (vite.config.ts). | Downscale and compress photos client-side before upload, code-split the citizen /report route, and test submission over throttled 3G profiles typical of disaster networks. |
| PERF04-BP02 | Performance Efficiency | Implemented |  | CloudFront with OAC, HTTPS redirect and CDK default compression and HTTP/2 (firstsignal-stack.ts:413-429); edge-optimized RestApi default; direct API Gateway service integrations remove Lambda hops. | — |
| PERF04-BP03 | Performance Efficiency | Not Applicable |  | No on-premises or hybrid connectivity; citizens and responders reach managed public endpoints over the internet (firstsignal-stack.ts:302-429). | — |
| PERF04-BP04 | Performance Efficiency | Not Applicable |  | No server fleet to balance; API Gateway, DynamoDB, SQS, Lambda and CloudFront distribute requests natively (firstsignal-stack.ts:302-429). | — |
| PERF04-BP05 | Performance Efficiency | Partially Implemented | Low | High-urgency Web Push with TTL suits wrist alerts (index.mjs:56), but the console polls the full list every 4 s (Console.tsx:19, 118) and citizens poll status every 2 s (Report.tsx:362). | Push feed deltas and citizen status over API Gateway WebSocket or AppSync subscriptions; enable HTTP/3 on CloudFront for lossy mobile networks. |
| PERF04-BP06 | Performance Efficiency | Implemented |  | Single US Region us-east-1 serving the Houston scenario (firstsignal.ts:26); US cross-Region inference profiles for Nova (firstsignal-stack.ts:214-216); CloudFront edge delivery. | — |
| PERF04-BP07 | Performance Efficiency | Partially Implemented | Low | API stage now has JSON access logs and X-Ray (firstsignal-stack.ts:301-309); still no CloudFront logs or RUM, and no evidence network metrics drive configuration changes. | Enable CloudFront standard logs and CloudWatch RUM on /report; compare API Gateway Latency with IntegrationLatency to separate network from backend time. |
| PERF05-BP01 | Performance Efficiency | Implemented |  | EMF TimeToTriage and WorkerLatency by lane (worker.py:201-209), X-Ray, access logs, and a dashboard of lane backlog, TTT p95 and Bedrock throttles (firstsignal-stack.ts:478-493) cover the critical path. | — |
| PERF05-BP02 | Performance Efficiency | Partially Implemented | Low | Strength: seeded 1,200-citizen surge re-run twice on v2 with reconciliation (after-harvey-2/results.json). Gap: harness only POSTs (surge.py:65); v2 status polling and console reads are not load-tested. | Extend Surge Lab to model citizen status polling and concurrent responder consoles, verifying the 300 rps default method throttle and GSI read load. |
| PERF05-BP03 | Performance Efficiency | Partially Implemented | Low | Automated degradation: adaptive retries, Nova Lite→Micro→rules fallback (worker.py:114-127) and scheduled re-triage absorbed 169 Bedrock throttles. Alarms trigger no remediation; sitrep and console load are never shed. | Wire throttle and lane-age alarms to automated actions, such as pausing sitrep or slowing console polling, with verification and an operator override. |
| PERF05-BP04 | Performance Efficiency | Partially Implemented | Low | Supported runtimes (python3.13, Node 22) on arm64 (firstsignal-stack.ts:192-193, 276-277), but first-generation Nova v1 model IDs (214-216) and no CI or dependency-update process. | Periodically benchmark newer Nova model generations and Lambda runtimes with Surge Lab and the injection suite; add automated dependency update checks. |
| PERF05-BP05 | Performance Efficiency | Not Implemented | Low | A dashboard now exists, but metrics are still reviewed only ad hoc per surge run (evidence/comparison/comparison.md); no scheduled performance review or trend tracking. | Hold a regular metrics review, and one after each surge test or incident, against KPI targets, tracking trends and action items. |
| COST01-BP01 | Cost Optimization | Not Implemented | Medium | Live: still 0 AWS Budgets; no forecast in README.md or review/DECISION.md, while public POST /reports (firstsignal-stack.ts:368) drives paid Rekognition, Guardrail, Bedrock and Polly calls per report. | Create an AWS Budgets cost budget scoped to tag project=firstsignal with forecasted-spend alerts at 50/80/100% to a confirmed subscriber. |
| COST01-BP02 | Cost Optimization | Not Implemented | Low | No cost goal or unit-cost target (cost per triaged report, idle-month ceiling) in README.md or DECISION.md; 0 budgets live to track one. | Set a cost-per-report target and an idle-month ceiling; track both monthly in Cost Explorer against a budget. |
| COST01-BP03 | Cost Optimization | Partially Implemented | Low | stage tag (infra/bin/firstsignal.ts:32) and before/after stages (scripts/deploy.ps1:6) exist; no owner or expiry tags, end date or decommission plan for the superseded 'before' stage. | Add owner and expiry tags per stage; record lifecycle milestones and destroy the superseded 'before' stage once the re-review completes. |
| COST01-BP04 | Cost Optimization | Partially Implemented | Low | v2 adopted arm64 on all Lambdas (firstsignal-stack.ts:193,277), EventBridge Pipes, Scheduler and Bedrock Guardrails (stack:171,247,140); still no documented cadence for reviewing new services or pricing. | Run a quarterly What's New and pricing check (Bedrock prompt caching, newer Nova models, service tiers) and log adopt/reject decisions. |
| COST02-BP01 | Cost Optimization | Partially Implemented | Low | Stack-wide project and stage tags only (infra/bin/firstsignal.ts:31-32); no component or owner tags; Nova calls use untagged system inference profiles (firstsignal-stack.ts:204,214-216). | Activate project/stage as cost allocation tags, add component tags, and use tagged Bedrock application inference profiles so Nova spend is attributable. |
| COST02-BP02 | Cost Optimization | Not Implemented | Low | EMF counts Triaged by Engine/Lane (worker.py:201-209), but token usage returned (triage.py:108-109) is discarded; report stores only model and latency (worker.py:156-157); no cost-per-report allocation. | Emit tokens, AI calls and Polly characters per report as EMF metrics; join with tagged CUR data to report cost per triaged report. |
| COST02-BP03 | Cost Optimization | Not Implemented | Medium | Live: 0 Budgets, no Cost Anomaly Detection; the 6 alarms are operational only (stack:470-475) and OpsAlarms has 0 confirmed subscribers, so no spend signal reaches anyone. | Enable Cost Anomaly Detection (service and tag monitors) plus Bedrock/Polly usage alarms, alerting a confirmed subscriber. |
| COST03-BP01 | Cost Optimization | Partially Implemented | Low | All resources in one tagged CDK stack (firstsignal-stack.ts:48-513; bin:31-32); live: still no CloudTrail trail and no AWS Config evidenced to record resource changes over time. | Enable AWS Config (or Resource Explorer) and a CloudTrail trail; periodically check stack drift and resources outside the stack. |
| COST03-BP02 | Cost Optimization | Partially Implemented | Low | Serverless, scales to zero; DESTROY/autoDeleteObjects on Media and Site (stack:88-89,411); Reports table now RETAIN with deletion protection (stack:60-61); no standard decommission process. | Adopt a short decommission checklist (confirm unused, export data, disable deletion protection, destroy) and schedule teardown of idle demo stages. |
| COST03-BP03 | Cost Optimization | Partially Implemented | Low | Improved: 30-day log retention (stack:190,281,301); Media lifecycle expires replies, transcripts and noncurrent versions (stack:83-87). Gaps: uploads/ never expire, Reports table has no TTL (stack:55-62), no written policy. | Write a retention policy; add expiry for uploads/ photos and voice notes, abort incomplete multipart uploads, and a DynamoDB TTL matching it. |
| COST04-BP01 | Cost Optimization | Partially Implemented | Low | No VPC or NAT; single Region (infra/bin/firstsignal.ts:26); CloudFront fronts the SPA and replies (stack:413-429); data-transfer cost components still undocumented. | Document transfer paths (CloudFront egress, API responses, presigned S3 GETs, status polling) and expected cost per report and per console-hour. |
| COST04-BP02 | Cost Optimization | Not Implemented | Low | No transfer model; console re-fetches the full 24 h list (up to 3,000 items) every 4 s (Console.tsx:19,118; reports_api.py:30-33); citizens poll status every 2 s (Report.tsx:362). | Model bytes per report and per console-hour at Harvey scale using Surge Lab runs, including status-polling traffic. |
| COST04-BP03 | Cost Optimization | Partially Implemented | Low | Slim projections on status and list (get-status.vm:5; reports_api.py:41-44), but the client never passes the supported `since` (api.ts:166; reports_api.py:30) and photos upload unresized (Report.tsx:121). | Pass `since` for incremental console polls and resize/compress photos client-side to cut egress, Lambda reads and Nova image tokens. |
| COST05-BP01 | Cost Optimization | Not Implemented | Low | README.md and DECISION.md set reliability priorities and alarm thresholds (stack:470-471), but no cost requirements, ceilings or cost/latency trade-off priorities for this life-safety workload. | Document prioritized requirements (report durability, triage latency, cost ceiling per disaster day) to steer service trade-offs. |
| COST05-BP02 | Cost Optimization | Partially Implemented | Low | Per report: Rekognition ×2 (worker.py:100-101), Comprehend/Translate or Nova Micro (language.py:47-66), ApplyGuardrail (guard.py:17), Nova Lite (triage.py:94), Polly neural (reply.py:51-52); no per-component cost breakdown. | Break down per-report cost by service in Cost Explorer; target the largest drivers (likely Polly neural and Rekognition) first. |
| COST05-BP03 | Cost Optimization | Implemented |  | Fully managed components; v2 removes Lambda from the accept path via API Gateway service integrations to DynamoDB, plus Pipes, SQS and Scheduler (firstsignal-stack.ts:368-403,171,247). | — |
| COST05-BP04 | Cost Optimization | Implemented |  | No commercial licences: open-source web-push (services/notifier/package.json:13-15), React/MapLibre front end, AWS-native managed services. | — |
| COST05-BP05 | Cost Optimization | Partially Implemented | Medium | Fixed: Scans→GSI Query (reports_api.py:31-32), moderation acted on (worker.py:102), English heuristic skips model (language.py:22-24). Gaps: Polly default-on (put-report.vm:27), retriage fully reprocesses PROVISIONAL reports every 2 min (retriage.py:23-37). | Make spoken replies opt-in; on re-triage reuse stored labels, translation and audio and cap attempts per report; use `since` for console polling. |
| COST05-BP06 | Cost Optimization | Not Implemented | Low | Surge Lab snapshots invocations, throttles and errors only (tools/surge/cw_snapshot.py:65-78); no token, per-service cost or Cost Explorer review recorded for either v2 surge run. | Add Bedrock token counts and per-service cost to Surge Lab outputs; review cost per run alongside reliability results. |
| COST06-BP01 | Cost Optimization | Not Implemented | Low | Surge Lab models load (1,200 citizens in 120 s, evidence/comparison/comparison.md:3), but no cost model for idle months, surge runs or Harvey-scale daily volume exists in the repo. | Build a per-report × volume cost model (idle, normal, 7× surge) and validate it against billed Surge Lab runs. |
| COST06-BP02 | Cost Optimization | Partially Implemented | Low | arm64 everywhere (stack:193,277); 256 MB for light functions (stack:239,259,267); worker concurrency sized to Bedrock RPM (stack:235-236). Other functions default to 1024 MB (stack:195) without tuning data. | Run Lambda Power Tuning or Compute Optimizer for the worker, ReportsApi and Sitrep, and right-size memory from measured duration and cost. |
| COST06-BP03 | Cost Optimization | Implemented |  | Lambda with SQS event-source scaling (stack:235-236), API Gateway and DynamoDB PAY_PER_REQUEST (stack:57,73) scale with demand automatically; no fixed capacity to size. | — |
| COST06-BP04 | Cost Optimization | Not Applicable |  | Single-team, single-stack prototype; no common functions duplicated across teams or accounts to consolidate (one Python asset serves six functions, stack:188). | — |
| COST07-BP01 | Cost Optimization | Implemented |  | On-demand pricing everywhere (DynamoDB PAY_PER_REQUEST stack:57,73; Bedrock on-demand) fits a near-zero baseline with disaster spikes; commitments would sit idle. | — |
| COST07-BP02 | Cost Optimization | Implemented |  | us-east-1 (infra/bin/firstsignal.ts:26) is among the lowest-priced Regions and close to Houston users; Nova via US cross-Region profiles (stack:204,214-216). | — |
| COST07-BP03 | Cost Optimization | Not Applicable |  | No paid third-party products or agreements; Web Push uses browser push services via open-source web-push (WristNotifier, stack:272-291). | — |
| COST08-BP01 | Cost Optimization | Implemented |  | Demand profile simulated with the seeded Surge Lab (1,200 citizens in 120 s) and re-run on v2 (evidence/after/surge/after-harvey-1, after-harvey-2; comparison.md:3). | — |
| COST08-BP02 | Cost Optimization | Implemented |  | API throttling 300/600 and POST /reports 500/1000 (stack:311-313); SQS lanes with maxConcurrency 4/2 (stack:235-236) smooth Bedrock use; measured 0 lost, 0 Lambda throttles. | — |
| COST08-BP03 | Cost Optimization | Implemented |  | Resources consumed per request (Lambda, on-demand DynamoDB/Bedrock); Nova Pro sitrep only when a responder opens it (Console.tsx:423); 2-minute re-triage sweep is a small GSI Query (retriage.py:23-24). | — |
| COST09-BP01 | Cost Optimization | Partially Implemented | Low | Review process now evidenced: v1 WA review, DECISION.md prioritising its findings, and this v2 re-review; no defined cadence, cost criteria or owner for recurring cost reviews. | Define a lightweight quarterly cost review plus triggers (post-surge, model change), with an owner and recorded decisions. |
| COST09-BP02 | Cost Optimization | Partially Implemented | Low | One optimization cycle shipped from the review: Scans→GSI Query (reports_api.py:31-32; sitrep.py:25), arm64, log retention, S3 lifecycle (DECISION.md:48); not repeated or driven by cost data. | After each surge run, review top cost drivers from tagged billing data and ship one optimization (photo resize, `since` polling, memory tuning). |
| COST10-BP01 | Cost Optimization | Partially Implemented | Low | CDK IaC with synth-time Aspects (infra/lib/guardrails/index.ts:12-16), log retention and lifecycle in code; still manual deploy (scripts/deploy.ps1:25), no pipeline or scheduled teardown of idle stages. | Add a cost-hygiene Aspect (e.g., fail synth on buckets without lifecycle) and a pipeline with scheduled teardown of idle demo stages. |
| COST10-BP02 | Cost Optimization | Not Implemented | Low | No AI-assisted cost analysis (Amazon Q, natural-language Cost Explorer) evidenced; cost data still not ready (0 budgets, Bedrock spend unattributed via untagged system profiles). | Once tags are active, use an AI assistant for monthly natural-language cost reviews, with human approval of any change. |
| SUS01-BP01 | Sustainability | Partially Implemented | Low | EMF Triaged, WorkerLatency and TimeToTriage per report (worker.py:201-209); token usage computed (triage.py:108-109) but not persisted or emitted; no RUE metric such as tokens or GB-seconds per report. | Emit Bedrock input/output tokens and Lambda GB-seconds per triaged report as EMF metrics; track RUE trends per surge run. |
| SUS01-BP02 | Sustainability | Not Implemented | Low | Ops dashboard (firstsignal-stack.ts:478-493) shows throughput and errors but no efficiency ratios; no AWS carbon footprint or sustainability data combined with usage. | Add RUE widgets (tokens and GB-seconds per triaged report) and review them monthly alongside account emissions from the AWS sustainability tooling. |
| SUS01-BP03 | Sustainability | Not Implemented | Low | Region hard-pinned to us-east-1 (infra/bin/firstsignal.ts:26); no documented Region-selection criteria referencing grid carbon intensity or sustainability goals. | Document Region rationale; compare US Regions offering Nova on latency to Gulf Coast users and grid carbon data before adding Regions. |
| SUS02-BP01 | Sustainability | Implemented |  | All compute is Lambda; accept/status paths are API Gateway→DynamoDB with no compute (firstsignal-stack.ts:368-403); DynamoDB on-demand (57,73), SQS, CloudFront scale with demand and to zero. | — |
| SUS02-BP02 | Sustainability | Partially Implemented | Low | Stages are IaC (scripts/deploy.ps1:6,25) with 30-day log retention (firstsignal-stack.ts:190); surge tests still run on the long-lived stack; RETAIN plus deletion protection (60-61) keeps synthetic run data after teardown. | Deploy an ephemeral stage per Surge Lab run with a non-retained table and cdk destroy afterwards; keep RETAIN for the production stage only. |
| SUS02-BP03 | Sustainability | Partially Implemented | Low | Model tiering (Lite/Micro) and lane budgets fit Bedrock RPM; but Python Lambdas default 1024 MB unprofiled (firstsignal-stack.ts:195), and Polly audio synthesized for nearly every report since wantsAudio defaults true (put-report.vm:27). | Right-size memory with AWS Lambda Power Tuning or Compute Optimizer; synthesize reply audio only when requested or when the citizen opens playback. |
| SUS02-BP04 | Sustainability | Not Applicable |  | No steady-state baseload: load near zero outside disasters; everything on-demand (firstsignal-stack.ts:57,73,189-202), so no provisioned or committed capacity to right-size. | — |
| SUS03-BP01 | Sustainability | Partially Implemented | Low | Scans replaced by byFeed GSI Queries (reports_api.py:26-38; sitrep.py:25; retriage.py:23), Transcribe busy-wait removed, no compute on accept; console still re-fetches the 24 h window every 4 s (api.ts:166). | Pass since for delta fetches and back off polling when idle or hidden; cache sitrep output until reports change. |
| SUS03-BP02 | Sustainability | Implemented |  | Storage-first intake plus critical/standard SQS lanes with MaximumConcurrency 4/2 (firstsignal-stack.ts:153-185,235-236) flattened the surge: 1 attempt per citizen, 0 Lambda throttles, backlog drained in ~3.5 min. | — |
| SUS03-BP03 | Sustainability | Partially Implemented | Low | Efficient: English heuristic skips model calls (language.py:19-24), Nova Micro/Lite, static replies (reply.py:12-24). Gaps: Nova Pro sitrep regenerated per request, uncached (sitrep.py:12,36-41); photos analysed by Rekognition and Nova (worker.py:100-104). | Benchmark Nova Lite against Pro for sitrep; cache sitrep until data changes; drop DetectLabels if Nova vision alone meets triage accuracy. |
| SUS03-BP04 | Sustainability | Implemented |  | All seven application Lambdas run arm64/Graviton (firstsignal-stack.ts:193,277), confirmed live; only CDK-internal custom-resource handlers keep the default architecture. | — |
| SUS04-BP01 | Sustainability | Partially Implemented | Low | 30-day log retention (firstsignal-stack.ts:190,281,301) and S3 lifecycle expiring replies/, transcripts/ and noncurrent versions (83-87); but no Reports TTL, uploads/ never expire, synthetic runId data retained. | Define a retention policy: add DynamoDB TTL for synthetic runId test data and expire uploads/ after the incident retention period. |
| SUS04-BP02 | Sustainability | Partially Implemented | Medium | CloudFront compression by default; MP3 replies; but routes statically imported into one bundle, no code splitting (web/src/main.tsx:5-7), and full-resolution photos uploaded unresized (Report.tsx:121). | Resize/compress photos client-side (e.g., ≤1600 px JPEG/WebP) before upload; lazy-load Console and Landing routes with React.lazy to shrink the citizen bundle. |
| SUS04-BP03 | Sustainability | Partially Implemented | Medium | Good: async Streams→Pipes→SQS and GetItem status integration without Lambda (firstsignal-stack.ts:165-185,389-403). Gaps: console polls every 4 s without since (Console.tsx:19; api.ts:166); citizens poll status every 2 s (Report.tsx:362). | Pass since for delta fetches, back off and jitter citizen polling, or push updates via API Gateway WebSocket or AppSync subscriptions. |
| FND01-BP01 | Cloud Foundations | Not Implemented | Medium | Single standalone account with no AWS Organizations evidence; both stages pinned to that one account (infra/bin/firstsignal.ts:26). | Create an AWS Organization (or Control Tower landing zone) with a dedicated FirstSignal workload account, separate from the management account and other projects. |
| FND01-BP02 | Cloud Foundations | Cannot Determine |  | Personal single-owner account; named billing, security and operations owners and alternate contacts not in evidence; the ops alarm topic has no subscriber (no opsEmail). | Confirm named owners and record billing, security and operations alternate contacts in Account Management. |
| FND01-BP03 | Cloud Foundations | Not Implemented | Medium | FirstSignal-Before and FirstSignal-After deploy to the same account (scripts/deploy.ps1:6,25), alongside other projects' stacks; no dev/test/prod account separation. | Move FirstSignal into its own accounts (at least non-prod and prod), isolated from other projects' stacks and credentials. |
| FND01-BP04 | Cloud Foundations | Partially Implemented | Low | Stages are CDK-parameterized (infra/bin/firstsignal.ts:9,20) and demo regressions are context-gated (firstsignal-stack.ts:496-498), but experiments and surge tests run in the shared account. | Use a sandbox account with budget alerts for experiments and surge tests; tag stacks with owner and expiry date for cleanup. |
| FND02-BP01 | Cloud Foundations | Cannot Determine |  | Root user MFA, absence of root access keys and alternate contacts were not collected in the v2 evidence pack. | Provide IAM account summary (AccountMFAEnabled, AccountAccessKeysPresent) and alternate contacts; ensure root has MFA and no access keys. |
| FND02-BP02 | Cloud Foundations | Not Implemented | High | Deployer is still an IAM user with long-lived AdministratorAccess keys (live; profile homesafe, scripts/deploy.ps1:25); static keys bypass MFA. Cognito responders also have MFA OFF (stack:129-137). | Replace IAM user keys with aws login or IAM Identity Center short-term credentials protected by MFA; then deactivate and delete the access keys. |
| FND02-BP03 | Cloud Foundations | Not Implemented | Medium | Human AWS access is a local IAM user, not federated; no IAM Identity Center or external IdP evidence (README.md:51 requires profile homesafe). | Enable IAM Identity Center (account or organization instance) with MFA and least-privilege permission sets; retire IAM users for humans. |
| FND02-BP04 | Cloud Foundations | Cannot Determine |  | Joiner/mover/leaver process for AWS access, and who else holds credentials to this shared account, are not in the evidence pack. | Document who has access, review cadence and offboarding steps; Identity Center groups simplify lifecycle management. |
| FND02-BP05 | Cloud Foundations | Partially Implemented | Medium | Workload roles tightened: Bedrock scoped to Nova ARNs (firstsignal-stack.ts:203-206,225), API role PutItem/GetItem only (332). The deployer still holds AdministratorAccess via long-lived keys (live). | Limit the deployer to assuming CDK bootstrap roles; narrow remaining broad grants (worker Media read/write, ReportsApi table read/write). |
| FND02-BP06 | Cloud Foundations | Not Implemented | Medium | No Organizations, so no SCPs or RCPs; no permissions boundaries in the stack; the admin principal can disable logging or act in any Region. | In an Organization, apply SCPs (deny CloudTrail/GuardDuty tampering, restrict Regions to us-east-1); meanwhile apply permissions boundaries to the deployer. |
| FND02-BP07 | Cloud Foundations | Partially Implemented | Low | Buckets block public access and enforce TLS (firstsignal-stack.ts:79-80,410), CloudFront uses OAC (415,422); no aws:PrincipalOrgID or aws:ResourceAccount perimeter conditions on resource policies. | Add identity and resource perimeter conditions (aws:PrincipalOrgID, aws:ResourceAccount) via bucket policies and RCPs once in an Organization. |
| FND02-BP08 | Cloud Foundations | Not Implemented | Medium | Long-lived IAM user access keys still in use (live); no rotation, credential-report process or access-keys-rotated rule evidenced. | Eliminate long-term keys; until then rotate them at most every 90 days, review the IAM credential report monthly, and enable the access-keys-rotated rule. |
| FND02-BP09 | Cloud Foundations | Partially Implemented | Low | One review-driven refinement: InvokeModel narrowed from `*` to Nova ARNs (firstsignal-stack.ts:203-206,225), ApplyGuardrail scoped (226). No IAM Access Analyzer evidence or recurring review cadence. | Enable an IAM Access Analyzer unused-access analyzer and review its findings at each release, alongside periodic Well-Architected re-reviews. |
| FND02-BP10 | Cloud Foundations | Partially Implemented | Medium | Lambdas, Pipes, Scheduler and API Gateway use IAM service roles (firstsignal-stack.ts:167,245,331); no CI/CD; deploy and helper scripts use the human IAM user keys (scripts/deploy.ps1:25). | When adding CI/CD, use GitHub OIDC federation to a scoped deploy role; never store IAM user keys in pipelines or tools. |
| FND03-BP01 | Cloud Foundations | Partially Implemented | Low | Workload standard codified: FS-04 requires X-Ray and a retained log group on every app Lambda (guardrails/index.ts:51-58); 30-day retention, EMF metrics. No documented organization standard or Bedrock/CloudFront logging. | Document the baseline (retention, structured logs, tracing, standard alarms, invocation logging) as an organization policy and extend the Aspects to enforce it. |
| FND03-BP02 | Cloud Foundations | Not Applicable |  | Single standalone account; no other accounts exist to aggregate telemetry from. | — |
| FND03-BP03 | Cloud Foundations | Partially Implemented | Medium | Six alarms route to the OpsAlarms topic (firstsignal-stack.ts:449-476), but it has 0 confirmed subscriptions (no opsEmail); no EventBridge rules for AWS Health or security events. | Supply opsEmail and confirm an on-call subscription; add EventBridge rules for AWS Health and security events to the same topic. |
| FND04-BP01 | Cloud Foundations | Partially Implemented | Low | project and stage tags applied to all stack resources (infra/bin/firstsignal.ts:31-32); no owner, cost-center or data-classification keys and no tag policy enforcement. | Define required tag keys (project, stage, owner, data-classification) and enforce them with tag policies or a CDK Aspect check. |
| FND04-BP02 | Cloud Foundations | Partially Implemented | Low | Workload inventory exists only as the CDK/CloudFormation stack (139 resources, live); no Config recorder or Resource Explorer evidenced; account shared with other projects' stacks. | Enable an AWS Config recorder and AWS Resource Explorer for an account-wide inventory, filtered by the project tag. |
| FND04-BP03 | Cloud Foundations | Not Applicable |  | Single-builder prototype with one CDK app and its own guardrail Aspects; no multiple teams consuming shared patterns, catalogs or hardened images. | — |
| FND04-BP04 | Cloud Foundations | Partially Implemented | Low | Serverless only; AWS-managed runtimes python3.13/nodejs22.x (firstsignal-stack.ts:192,276) are patched by AWS; no dependency-update mechanism (no CI, no Dependabot). | Add Dependabot or scheduled npm audit/pip-audit for services and web; track Lambda runtime deprecations through AWS Health. |
| FND04-BP05 | Cloud Foundations | Partially Implemented | Medium | Design budgets the 10-concurrency quota (MaxConcurrency 4/2, firstsignal-stack.ts:235-236; 0 throttles, peak 9) and alarms on Bedrock throttling (475). No quota monitoring, usage-versus-quota alarms or increase requests. | Request Lambda concurrency and Bedrock RPM increases via Service Quotas before production; alarm on usage versus quota; re-check before each event. |
| FND04-BP06 | Cloud Foundations | Partially Implemented | Medium | PITR on both tables, enforced by FS-03 (guardrails/index.ts:44-50); Reports RETAIN and deletion protection (firstsignal-stack.ts:59-61); Media versioned. Still 0 AWS Backup plans or isolated copies. | Add an AWS Backup plan selected by project tag with a separate vault (Vault Lock), and set RETAIN on the Media bucket. |
| FND04-BP07 | Cloud Foundations | Not Implemented | Medium | Single Region us-east-1 pinned (infra/bin/firstsignal.ts:26); no table, bucket or CloudFront origin replication or failover; no RTO/RPO documented. | Define RTO/RPO; if justified, add a DynamoDB global table and S3 replication to a second Region with a documented failover runbook. |
| FND04-BP08 | Cloud Foundations | Partially Implemented | Low | Surge Lab replays and injection red team (tools/surge/) re-run against v2; AWS FIS still SubscriptionRequired; tests run in the shared account against the live stage. | Run surge tests in a dedicated test account; enable AWS FIS for fault-injection experiments on Lambda, SQS and Bedrock dependencies. |
| FND05-BP01 | Cloud Foundations | Partially Implemented | Medium | CDK Aspects FS-01..04 fail cdk synth on regressions (guardrails/index.ts:17-59, bin/firstsignal.ts:30), verified via demoRegression; rules are reliability-only, a warn mode exists, no cdk-nag or cfn-guard. | Add cdk-nag AwsSolutions or cfn-guard security rules (encryption, MFA, wildcard IAM, secrets in env) to the Aspects; disallow warn mode for deploys. |
| FND05-BP02 | Cloud Foundations | Cannot Determine |  | No documented break-glass procedure in repo; root user protection and any alternate administrative path are not in evidence. | Provide the break-glass design: root MFA custody, emergency role, alerting on its use, and periodic access tests. |
| FND05-BP03 | Cloud Foundations | Not Implemented | Medium | Still 0 CloudTrail trails (live); only the default 90-day management event history; no data events and no log-file validation. | Create a multi-Region CloudTrail trail to an encrypted, access-restricted S3 bucket with log-file validation; add S3 data events for the Media bucket. |
| FND05-BP04 | Cloud Foundations | Partially Implemented | Low | Explicit 30-day Lambda log groups, API JSON access logs (firstsignal-stack.ts:301-309), X-Ray on API and Lambdas, EMF metrics. No CloudFront, S3 or Bedrock logs; no log archive. | Send CloudFront and S3 access logs and Bedrock invocation logs to a dedicated log bucket; centralize in a log-archive account later. |
| FND05-BP05 | Cloud Foundations | Not Implemented | Low | No AWS Config recorder evidenced (v1: 0) and none added in v2; no configuration history beyond CloudFormation stack templates. | Enable AWS Config recording in us-east-1 with delivery to an S3 log bucket. |
| FND05-BP06 | Cloud Foundations | Not Implemented | Low | No Config rules, Security Hub (SubscriptionRequired) or remediation automation; deployed non-compliant resources (MFA off, plaintext secret) are neither flagged nor fixed. | Enable Config managed rules or a conformance pack and Security Hub when available; auto-remediate high-severity rules with SSM Automation. |
| FND05-BP07 | Cloud Foundations | Not Implemented | Medium | GuardDuty still SubscriptionRequired; no account threat detection while long-lived admin keys exist. The Bedrock Guardrail (firstsignal-stack.ts:140-146) detects prompt attacks at the application layer only. | Upgrade the account plan and enable GuardDuty (including Lambda and S3 protection) with findings routed to a confirmed SNS email. |
| FND05-BP08 | Cloud Foundations | Not Implemented | Low | No Amazon Inspector Lambda scanning, dependency scanning or SBOM; no CI pipeline exists to host checks (no .github, no CodePipeline). | Enable Amazon Inspector Lambda scanning; add npm audit and pip-audit steps to scripts/deploy.ps1. |
| FND05-BP09 | Cloud Foundations | Not Implemented | Low | No CloudTrail trail, Detective, Security Lake or Athena log queries; investigations limited to event history, 30-day API access logs and X-Ray traces. | After enabling CloudTrail, set up CloudTrail Lake or Athena tables for queries and document an investigation runbook. |
| FND05-BP10 | Cloud Foundations | Not Implemented | Low | No forensic account or evidence preservation: no Object Lock, no trail; Media versioned (firstsignal-stack.ts:81) but DESTROY with autoDeleteObjects (88-89); log groups DESTROY. | Retain Media and logs on stack deletion, keep logs in a separate log-archive account, and document capture of Lambda versions and logs. |
| FND05-BP11 | Cloud Foundations | Partially Implemented | Medium | Default encryption only (AWS-owned DynamoDB keys, SSE-S3), TLS enforced on buckets and queues; no KMS CMKs; VAPID private key still plaintext in Lambda env (firstsignal-stack.ts:288). | Move the VAPID private key to Secrets Manager; adopt a KMS standard (CMKs for sensitive tables, buckets, SNS) and TLS 1.2 minimum via custom certificate. |
| FND06-BP01 | Cloud Foundations | Cannot Determine |  | Data Exports (CUR 2.0) and Cost Explorer configuration were not collected in the evidence pack. | Provide Data Exports status; if absent, enable a CUR 2.0 export to S3 with resource IDs and hourly granularity. |
| FND06-BP02 | Cloud Foundations | Partially Implemented | Low | project/stage tags (infra/bin/firstsignal.ts:31-32) are the only way to split this workload's cost from other projects; activation as cost allocation tags unknown. | Activate project and stage as cost allocation tags; define a Cost Category per project for the shared account. |
| FND06-BP03 | Cloud Foundations | Not Implemented | Medium | No AWS Budgets or anomaly monitor codified or evidenced (v1 live: 0); unauthenticated POST /reports (firstsignal-stack.ts:368) drives Bedrock spend via up to 6 concurrent workers, unalerted. | Create monthly cost and credit budgets with email alerts, a project-tag budget, and a Cost Anomaly Detection monitor. |
| FND06-BP04 | Cloud Foundations | Not Applicable |  | No licensed software or third-party agreements; only managed AWS services and open-source packages (infra/package.json:13-22). | — |
| FND06-BP05 | Cloud Foundations | Not Applicable |  | Single personal account with one prototype; no organization or FinOps function to own organization-wide KPIs. | — |
| FND06-BP06 | Cloud Foundations | Not Applicable |  | On-demand serverless with near-zero baseline and disaster spikes (PAY_PER_REQUEST, firstsignal-stack.ts:57,73); no steady usage to commit to. | — |
| FND07-BP01 | Cloud Foundations | Not Applicable |  | No VPCs or hybrid connectivity: stack imports no aws-ec2 (firstsignal-stack.ts:1-28), Lambdas are not VPC-attached; only managed public endpoints. | — |
| FND07-BP02 | Cloud Foundations | Not Implemented | Medium | Still 0 WAF web ACLs (REGIONAL and CLOUDFRONT); only API stage throttling (firstsignal-stack.ts:311-313) protects public POST /reports and /uploads; no Shield Advanced or Firewall Manager. | Attach AWS WAF web ACLs with managed rule groups and rate-based rules to the CloudFront distribution and the API Gateway stage. |
| FND07-BP03 | Cloud Foundations | Not Applicable |  | No custom domains or private DNS; default `*.cloudfront.net` and execute-api hostnames; no Route 53 constructs (firstsignal-stack.ts:1-28). | — |

## Lens Findings — Generative AI Lens

**Lens scorecard:**

| Item | v1 | v2 |
|---|---|---|
| Derived lens score | 3.0 | **3.3** |
| Implemented | — | 11 |
| Partially Implemented | — | 19 |
| Not Implemented | — | 6 |
| Not Applicable | — | 15 |
| Risk (Critical / High / Medium / Low) | 3 / 3 / 10 / 12 | 0 / 2 / 10 / 13 |

| BP ID | Status | Risk Level | Evidence | Recommendation |
|-------|--------|----------|----------|-----------------|
| GENCOST01-BP01 | Implemented |  | Tiered by task: Nova Micro language and fallback (stack:215-216), Nova Lite multimodal triage (stack:214), Nova Pro only for on-demand sitrep (sitrep.py:12); English heuristic skips a model call (language.py:22-24). | — |
| GENCOST02-BP01 | Partially Implemented | Medium | On-demand only; queue lanes drain at the ~200 RPM Nova Lite quota (standard p95 212.7 s, critical p95 62.1 s, comparison.md); no Provisioned Throughput, service-tier or quota-increase analysis. | Size surge RPM/TPM from Surge Lab; pre-arrange quota increases or evaluate a priority tier or Provisioned Throughput for declared disasters; keep on-demand for baseline. |
| GENCOST02-BP02 | Not Applicable |  | No self-hosted model endpoints; all inference is on-demand serverless Amazon Bedrock (Converse, ApplyGuardrail), leaving no hosting infrastructure to right-size or schedule. | — |
| GENCOST03-BP01 | Partially Implemented | Low | Text capped at 2000 chars by the request model (stack:342-343); sitrep sends 120 one-line rows (sitrep.py:25-35); photos sent at original size (worker.py:103); token counts discarded (triage.py:108-109). | Downscale photos to the model's effective resolution before Converse; persist inputTokens per call and alarm on prompt-size growth. |
| GENCOST03-BP02 | Implemented |  | maxTokens on every call (triage.py:99; language.py:62,85; sitrep.py:40); prompt bounds summary and rationale length (triage.py:33); normalize truncates fields (triage.py:129-130). | — |
| GENCOST03-BP03 | Not Implemented | Low | No cachePoint in any Converse call; static system prompt plus SPOTLIGHT and tool schema (triage.py:20-64) repeat per request and may sit near the minimum cacheable prefix. | Measure static-prefix tokens; if above the cache minimum add a cachePoint after system/tools, otherwise record caching as evaluated and not beneficial. |
| GENCOST03-BP04 | Implemented |  | ApplyGuardrail evaluates only citizen text and its translation (guard.py:14-18; worker.py:109); system prompt, rubric and metadata are never sent, matching the lens's application-side filtering guidance. | — |
| GENCOST04-BP01 | Not Applicable |  | No embeddings, vector store or RAG in the workload. | — |
| GENCOST05-BP01 | Not Applicable |  | No agents or autonomous loops; worker runs a fixed Lite→Micro→rules chain (worker.py:116-127). The retriage re-queue loop (retriage.py:20-39) is non-agentic, covered under COST05-BP05. | — |
| GENOPS01-BP01 | Partially Implemented | Medium | Surge Lab recall (reconcile.py:106; 100% P1/P2) and injection red team (tools/surge/injection.py:28-40) re-run manually for v2; no scheduled or pre-deploy evaluation, no over-triage or category accuracy. | Schedule Surge Lab and red-team runs before every prompt/model change; track recall, over-triage, category accuracy and hijack rate against release thresholds. |
| GENOPS01-BP02 | Not Implemented | Medium | REVIEW items surface in the console (Console.tsx:304), but responders can only PATCH status (reports_api.py:59-69); no priority/category correction, mis-triage flag or citizen feedback captured. | Add a responder priority/category override with reason; store overrides as labelled feedback and monitor override rate per model and prompt version. |
| GENOPS02-BP01 | Partially Implemented | Medium | X-Ray on all Lambdas and API (stack:197,280,307), JSON access logs (stack:308-309), EMF metrics (worker.py:201-209), 6 alarms and dashboard (stack:470-493); OpsAlarms has 0 confirmed subscribers; no invocation logging. | Confirm an on-call subscription to OpsAlarms, enable Bedrock invocation logging, and add reportId correlation to all structured log lines. |
| GENOPS02-BP02 | Partially Implemented | Low | BedrockThrottling alarm and invocations-vs-throttles widget (stack:467,475,487), TimeToTriage and Triaged by engine (stack:484,489); tokens not emitted (triage.py:108-109), no per-model latency alarm, alarms unrouted. | Emit inputTokens/outputTokens and model latency per call as EMF; alarm on per-model latency and errors; route alarms to a confirmed subscriber. |
| GENOPS02-BP03 | Implemented |  | Storage-first PutItem (put-report.vm:16-18), SQS lanes with maxConcurrency (stack:235-236), adaptive retries (triage.py:9-11), Lite→Micro→rules fallback (worker.py:116-127), API throttling (stack:311-313); surge: 0 lost, 169 throttles absorbed. | — |
| GENOPS03-BP01 | Partially Implemented | Medium | Prompts remain source constants (triage.py:20-33,59-64; sitrep.py:15-20; language.py:59-60,82-83) with a `hardened` toggle; records store triageModel but no prompt version (worker.py:156-157). | Version prompts (Bedrock Prompt Management or versioned files), store promptVersion with every triage record, and gate prompt changes on the evaluation set. |
| GENOPS03-BP02 | Not Applicable |  | No agents or RAG workflows; request tracing is covered under GENOPS02-BP01. | — |
| GENOPS04-BP01 | Partially Implemented | Low | CDK now declares triage, fallback and language models plus guardrail and version (stack:140-150,214-218); SITREP_MODEL only a code default (sitrep.py:12); no invocation-logging config; manual deploy (deploy.ps1:25). | Declare every model ID and the Bedrock invocation-logging configuration in CDK, and run cdk deploy from a pipeline rather than a workstation. |
| GENOPS04-BP02 | Not Implemented | Medium | Still no CI/CD, unit tests, staging or automated eval gate; CDK Aspects (infra/lib/guardrails/index.ts:12-16) block infra regressions only, so prompt or model changes ship unevaluated. | Add a pipeline with a staging stage that runs the Surge Lab golden set and red team, blocking promotion when recall or hijack rate regress. |
| GENOPS05-BP01 | Not Applicable |  | No model customization; base Nova models with prompt and tool-schema engineering reach 100% critical recall in the v2 surge, so customization is out of scope. | — |
| GENPERF01-BP01 | Partially Implemented | Medium | Synthetic corpus with binary critical label (corpus.py:3-5) plus 12 attacks and 4 controls (injection.py:28-40); no expected priority/category per case; the Vietnamese bypass shows multilingual adversarial gaps. | Build a versioned golden set with expected priority, category and unit per report, including adversarial cases in all six languages and low-quality-photo cases. |
| GENPERF01-BP02 | Partially Implemented | Low | EMF TimeToTriage, WorkerLatency, Triaged by Engine/Lane (worker.py:201-209); triageLatencyMs stored (worker.py:157); tokens dropped; no metrics for language or sitrep calls (language.py:57-66; sitrep.py:36-41). | Publish per-call latency, tokens and model ID as EMF for every Converse call (triage, language, sitrep) and track p95 against an SLO. |
| GENPERF02-BP01 | Implemented |  | Surge Lab re-ran end-to-end load tests on v2 (after-harvey-1/2: 1,200 citizens in 120 s); CloudWatch captured 2,195 Bedrock invocations and 169 throttles (cloudwatch/numbers.json). | — |
| GENPERF02-BP02 | Implemented |  | Temperature 0 with forced toolChoice and JSON schema for triage (triage.py:98-99); temperature 0 for translation (language.py:62,85); 0.2 for sitrep (sitrep.py:40). | — |
| GENPERF02-BP03 | Partially Implemented | Low | Nova Lite reaches 100% critical recall; Nova Micro is now the triage fallback (stack:215) but its triage accuracy was never compared (used once in surge); no side-by-side model evaluation. | Run the golden set against Nova Micro, Lite and Pro via Bedrock Model Evaluation and record the selection and fallback rationale. |
| GENPERF03-BP01 | Implemented |  | All inference and guardrails use fully managed Amazon Bedrock (Converse, ApplyGuardrail) from serverless Lambda; no self-managed GPU hosting. | — |
| GENPERF04-BP01 | Not Applicable |  | No vector embeddings or vector store. | — |
| GENPERF04-BP02 | Not Applicable |  | No vector embeddings or vector store. | — |
| GENREL01-BP01 | Partially Implemented | Medium | Queue buffering, per-lane concurrency, adaptive retries, separate-quota Micro fallback and cross-Region profiles (stack:235-236; worker.py:116); BedrockThrottling alarm (stack:475). No quota increase or utilization alarm; standard drain bounded at 200 RPM. | Size required RPM/TPM from Surge Lab, request quota increases before hurricane season, and alarm on quota utilization rather than throttles alone. |
| GENREL02-BP01 | Partially Implemented | Low | Lambda, API Gateway, DynamoDB and SQS are multi-AZ by default and inference uses us.* cross-Region profiles (stack:204); the application still runs only in us-east-1 with no failover. | Acceptable for prototype; for production define a standby Region with DNS failover, and use bedrock-runtime VPC endpoints in two or more AZs if Lambdas move into a VPC. |
| GENREL03-BP01 | Implemented |  | Report stored before AI; Lite→Micro→rules PROVISIONAL chain (worker.py:116-129), 2-minute re-triage (retriage.py:20-39), partial-batch DLQs (worker.py:47-52), conditional idempotent writes (worker.py:170-177); 0 reports lost. | — |
| GENREL03-BP02 | Not Applicable |  | No agentic workflows; single-shot Converse calls bounded by a 30 s read timeout (triage.py:11) and the 90 s worker timeout (stack:210). | — |
| GENREL04-BP01 | Partially Implemented | Low | Prompts live as source-controlled constants with a `hardened` variant flag (triage.py:59-76); rollback only by redeploy; no catalog, version IDs or per-prompt change history. | Keep prompts in a versioned catalog (Bedrock Prompt Management) with immutable versions referenced by ID, enabling rollback without a code change. |
| GENREL04-BP02 | Partially Implemented | Low | Approved Nova ARNs and primary/fallback triage models now declared in CDK (stack:203-206,214-216); SITREP_MODEL still a code default (sitrep.py:12); no documented catalog with versions or rationale. | Keep the model catalog in one place (CDK context or SSM/AppConfig) covering every task, including sitrep, with selection rationale and review date. |
| GENREL05-BP01 | Implemented |  | All models invoked through US cross-Region inference profiles us.amazon.nova-lite/micro/pro-v1:0 (stack:204,214-216; sitrep.py:12), distributing load across US Regions. | — |
| GENREL05-BP02 | Not Applicable |  | No embedding data or vector store to replicate. | — |
| GENREL05-BP03 | Not Applicable |  | No agents or agent capabilities in the workload. | — |
| GENREL06-BP01 | Not Applicable |  | No distributed training or high-performance compute tasks. | — |
| GENSEC01-BP01 | Partially Implemented | Low | InvokeModel now scoped to Nova inference-profile and foundation-model ARNs (stack:203-206,225,264), ApplyGuardrail to the guardrail ARN (stack:226); worker and Sitrep still share all three models. | Scope the worker to Nova Lite/Micro and Sitrep to Nova Pro, and pin foundation-model ARNs to the profile's destination Regions. |
| GENSEC01-BP02 | Not Implemented | Low | Lambdas are not VPC-attached (stack:189-202); Bedrock reached over its public regional endpoint with TLS; no bedrock-runtime interface endpoint or endpoint policy. | Acceptable for prototype; for production place functions in private subnets with a bedrock-runtime interface endpoint whose policy allows only the approved models. |
| GENSEC01-BP03 | Not Applicable |  | Models never access data stores: record_triage tool is schema-only (triage.py:35-56); application code, not the model, reads and writes DynamoDB and S3. | — |
| GENSEC01-BP04 | Not Implemented | Medium | Live: Bedrock model invocation logging still disabled and no CloudTrail trail; only aggregate AWS/Bedrock Invocations on the dashboard (stack:487); no monitoring of who or what invokes models. | Create a CloudTrail trail, enable invocation logging to a KMS-encrypted, access-restricted, retention-bound destination (PII present), and alarm on anomalous invocation volume. |
| GENSEC02-BP01 | Partially Implemented | High | Guardrail is input-only PROMPT_ATTACK, outputStrength NONE (stack:145); REVIEW hold blocks dispatch (worker.py:131-137,183). Gaps: Nova Micro rewrites safety guidance unchecked (language.py:79-87; reply.py:43-44); Vietnamese attack still reached P1. | Ship pre-translated, human-vetted guidance per supported language as static text; add guardrail output checks or contextual grounding on sitrep and model-translated output. |
| GENSEC03-BP01 | Not Implemented | Medium | Live: still no CloudTrail trail; GuardDuty and Security Hub unavailable (SubscriptionRequired); Bedrock invocation logging disabled: no control-plane or data-access audit for Bedrock or the guardrail. | Enable a CloudTrail trail with log-file validation, AWS Config, GuardDuty when available, and invocation logging; alarm on guardrail and Bedrock configuration changes. |
| GENSEC04-BP01 | Partially Implemented | Low | Prompts are immutable constants in the deployed Lambda package (triage.py:20-64; sitrep.py:15-20), so changes need deploy access; no catalog, approval workflow or integrity check. | When moving prompts to a catalog, restrict edit rights with IAM, require reviewed versions, and reference prompts by immutable version ARN. |
| GENSEC04-BP02 | Partially Implemented | High | Schema validation (stack:334-364), PROMPT_ATTACK guardrail (guard.py:12-24), spotlight tags (triage.py:59-76): hijack 25%→8.3%, 3 held. Gaps: Vietnamese bypass reached P1; fixed tags unescaped; guardrail fails open (worker.py:110-111). | Escape or randomize delimiter tags, add a multilingual injection check for non-English text, red-team all six languages, and route guardrail errors to REVIEW. |
| GENSEC05-BP01 | Not Applicable |  | No agentic workflows; the forced tool call is structured output only, and the model executes no actions. | — |
| GENSEC06-BP01 | Not Applicable |  | No model training or fine-tuning data pipelines. | — |
| GENSUS01-BP01 | Implemented |  | Fully serverless: Lambda on SQS event sources, API Gateway service integrations, on-demand DynamoDB and Bedrock scale to zero between disasters (stack:57,235-236,368). | — |
| GENSUS01-BP02 | Not Applicable |  | No model customization. | — |
| GENSUS02-BP01 | Partially Implemented | Low | Improved: GSI Queries replace Scans (reports_api.py:31-32; sitrep.py:25), 30-day logs, replies/transcripts lifecycle (stack:83-87). Gaps: uploads never expire, no DynamoDB TTL, full 24 h list every 4 s (Console.tsx:19). | Add uploads/ expiration and DynamoDB TTL per a retention policy, poll incrementally with `since`, and downscale photos before storage and inference. |
| GENSUS03-BP01 | Implemented |  | Smallest capable models on high-volume paths (Nova Micro, Nova Lite); Nova Pro reserved for responder-triggered sitrep; heuristic and Comprehend/Translate tried before the LLM (language.py:45-56). | — |

## Critical and High Risk Findings

**There are no Critical findings.** The 16 High findings (plus 2 in the lens) fall into five root causes.

### RC-2r: Alarms exist but nobody receives them

**Findings:** OPS06-BP01, OPS06-BP03, REL06-BP03, REL11-BP06 (High).

| | |
|---|---|
| Description | Six alarms send to the OpsAlarms SNS topic, which has **0 confirmed subscriptions**. `opsEmail` is never passed by `deploy.ps1`. A breach changes alarm state but notifies no one. |
| Evidence | `infra/lib/firstsignal-stack.ts`: the alarm helper and the `opsEmail` subscription. Live: `SubscriptionsConfirmed=0`. |
| Impact × Likelihood | Severe × Medium = High |
| Recommendation | Make an on-call subscription mandatory at deploy (fail the deploy if it is missing). Add a ChatOps channel. Define an escalation path. |
| Effort | Low |
| AWS services | SNS, AWS Chatbot, CloudWatch |

### RC-5: No automated tests, deployment safety or rollback

**Findings:** OPS03-BP02, OPS04-BP02, OPS05-BP02, REL08-BP02 (High).

| | |
|---|---|
| Description | CDK Aspects guard the *structure*, but there are no unit or API tests, no pipeline, no canary and no alarm-based rollback. There are no playbooks for each alarm. |
| Evidence | `infra/package.json` test script; `scripts/deploy.ps1` with `--require-approval never`. |
| Recommendation | Unit tests for the VTL templates and the worker. Run the Surge Lab smoke test with a critical-recall gate in CI. Use CodeDeploy for Lambda with alarm-based rollback. Write a playbook per alarm. |
| Effort | Medium–High |

### RC-3: Disaster recovery

**Findings:** REL10-BP01, REL13-BP01, REL13-BP02 (High).

| | |
|---|---|
| Description | The workload runs in a single Region, and no RTO or RPO is defined. PITR bounds data loss within the Region only. |
| Recommendation | Define objectives. Deploy a pilot light with DynamoDB global tables and S3 replication. Run a game day. |
| Effort | High |

### RC-1r: Capacity headroom and recovery gaps

**REL01-BP06 and PERF02-BP04 (High):**
- Peak concurrency during the surge was 9 of the 10 allowed.
- Triage is bounded by the 4+2 consumer budgets and Bedrock's 200 RPM.
- Some critical reports routed through the standard lane took up to 217 s to triage.
- Recommendation: request quota increases as defence in depth, and size the consumer budgets against measured demand.

**REL11-BP03 (High):**
- Geofence routing and SNS run *after* the conditional update, so a failure at that point is not retried.
- *Calibration note:* the "27 of 230 P1 unassigned" count includes reports outside every team zone by design.

### RC-4r: Public AI input and output

**SEC05-BP03 (High):**
- There is still no WAF. Keyword routing could let a flood fill the critical lane.

**GENSEC04-BP02 (High):**
- Measured injection hijack rate is now 8.3%. The Vietnamese bypass remains.
- The delimiter tags are not escaped, and the guardrail fails open on errors.

**GENSEC02-BP01 (High):**
- The guardrail checks input only, and Nova Micro translates the safety guidance with no check.

**Recommendations:**
- WAF with rate-based rules and Bot Control.
- Fail closed to human review when the guardrail errors.
- An output-side guardrail or human-reviewed pre-translated guidance.
- Escape the delimiter tags.

### RC-6: Foundations

**FND02-BP02 (High):** the deployer is still an IAM user with long-lived administrator keys.

## Medium Risk Findings

There are 89 Medium findings, condensed below. New v2 gaps surfaced by this re-review include:
- Rekognition and Polly exceptions are not caught (REL05-BP01).
- The re-triage loop can repeat for 6 hours (REL05-BP03).
- Bedrock retries can exceed the worker timeout (REL05-BP05).
- The EMF `Lane` dimension counts keyword-routed reports as standard (REL06-BP02).
- The single-partition `byFeed` GSI.
- Citizen status polling stops at 180 s, while the standard-lane p95 is 213 s.
- The re-triage sweep re-runs paid Rekognition, Guardrail and Polly calls (COST05-BP05).

| ID | Pillar | Title | Gap (evidence) | Recommendation |
|----|--------|-------|----------------|----------------|
| OPS01-BP01 | Operational Excellence | Develop application telemetry | Worker emits EMF metrics (Triaged, TimeToTriage, WorkerLatency) and JSON error logs (worker.py:60-61,… | Adopt Powertools Logger/Metrics in every handler, log reportId at each step, and emit token usage, guardrail… |
| OPS01-BP02 | Operational Excellence | Develop user experience telemetry | Unchanged: accept and visibility latency measured only in Surge Lab (comparison.md:18-19); no RUM or canary;… | Add CloudWatch RUM to /report and /console and a Synthetics canary that submits a synthetic report and polls… |
| OPS01-BP03 | Operational Excellence | Develop dependency telemetry | Bedrock throttles alarmed and graphed (firstsignal-stack.ts:467, 475, 487); fallback engine visible via… | Emit metrics and logs for every dependency failure (guardrail, Rekognition, geo-places, Polly, Web Push),… |
| OPS03-BP01 | Operational Excellence | Adopt a configuration, build, and release pipeline | CDK IaC with synth-time guardrails (firstsignal.ts:30) and an account guard (deploy.ps1:12), but deploys run… | Move deploy.ps1 into CodePipeline or GitHub Actions: synth with guardrails, cdk diff review, and manual… |
| OPS03-BP04 | Operational Excellence | Fully automate integration and deployment | Unchanged: no CI/CD (no .github, buildspec or CodePipeline); every deploy runs manually from a developer… | Automate build, test and deploy on merge to main with staged promotion (staging then prod); stop manual CLI… |
| OPS04-BP01 | Operational Excellence | Employ and test safe deployment strategies | Single stage per stack; Lambdas deployed all at once without aliases or CodeDeploy… | Add a staging stack, deploy the worker through aliases with CodeDeploy canary, and prohibit hotswap outside… |
| OPS04-BP03 | Operational Excellence | Develop and test rollout for consuming external dependencies | Model IDs and guardrail version pinned (firstsignal-stack.ts:147-150, 214-218); Nova Lite→Micro→rules… | Test model, guardrail and SDK upgrades in a staging stack with the Surge Lab golden set and injection suite;… |
| OPS05-BP01 | Operational Excellence | Develop and test runbooks to perform procedures | Deploy and Surge Lab scripted (README.md:49-65); re-triage automated as code (retriage.py). No runbooks for… | Write tested runbooks, as code where possible, for DLQ redrive, quota increases, key rotation, responder… |
| OPS05-BP04 | Operational Excellence | Assess operational readiness | DECISION.md:50-60 records deferred items and v2 was re-tested in Surge Lab, but no ORR checklist: OpsAlarms… | Adopt an ORR checklist (confirmed alarm subscribers, runbooks, quotas, rollback, DR) as a release gate and… |
| SEC01-BP01 | Security | Separate workloads using accounts | Account and Region pinned (infra/bin/firstsignal.ts:26) and asserted (scripts/assert-naomi.ps1:4-11), but… | Move production into a dedicated account under AWS Organizations with SCPs; keep dev/test and surge testing… |
| SEC01-BP02 | Security | Identify and validate control objectives | Still no documented control objectives or compliance mapping for GPS, medical and contact data; Security Hub… | Define control objectives for location and health data, map each to a technical control, and validate them… |
| SEC01-BP05 | Security | Automate deployment of standard security controls | CDK codifies BPA, enforceSSL (S3 and SQS), OAC and security headers (stack:79-80,154-165,415-417); synth… | Add cdk-nag (AwsSolutions) security rules to the synth Aspects and deploy an account baseline (CloudTrail,… |
| SEC01-BP06 | Security | Identify threats and prioritize mitigations using a threat model | No threat model in repo; prompt injection is now red-teamed (tools/surge/injection.py), but intake flooding,… | Run a STRIDE threat model (e.g., Threat Composer) covering intake abuse, lane gaming, prompt injection and… |
| SEC02-BP01 | Security | Identify principals and identity use-cases | Principals distinct: anonymous citizens, Cognito responders (stack:129-137), per-service roles (Pipes,… | Require MFA (TOTP or passkeys) for responders, move to SRP or managed login with PKCE, and document the… |
| SEC02-BP02 | Security | Use temporary credentials | Lambdas, Pipes, Scheduler and API Gateway use role STS credentials; Location map key still noExpiry:true… | Give the map key an expiry and rotate it; deploy with IAM Identity Center or aws login short-term… |
| SEC02-BP03 | Security | Store and use secrets securely | VAPID private key still a plaintext WristNotifier env var (stack:288), hence in the CloudFormation template;… | Store the VAPID private key in Secrets Manager (KMS-encrypted), grant WristNotifier read access, fetch it at… |
| SEC02-BP05 | Security | Audit and rotate credentials periodically | No rotation for any credential: map key never expires (stack:115), static VAPID keypair from a local file… | Automate rotation: map key expiry with scheduled re-issue, VAPID rotation via Secrets Manager, and periodic… |
| SEC04-BP01 | Security | Configure service and application logging | Improved: API JSON access logs (stack:301-309), X-Ray, 30-day Lambda log retention (190,281). Still 0… | Create a multi-Region CloudTrail trail with S3 data events for Media, and enable CloudFront standard logs… |
| SEC04-BP02 | Security | Prepare metrics, alarms, and dashboards | Six alarms and an ops dashboard (stack:449-493), but operational only: no security alarms (sign-in failures,… | Add alarms on API 4XX and request-rate spikes and Cognito sign-in failures; supply opsEmail and confirm an… |
| SEC05-BP04 | Security | Automate network protection | Throttling limits are codified (stack:311-313), but no automated protection: no WAF managed rule groups,… | Define WAF web ACLs with AWS Managed Rules in CDK so protection deploys with the stack; automate IP-set… |
| SEC06-BP01 | Security | Perform vulnerability management | No Inspector Lambda scanning, dependency audit or Dependabot (no .github); caret ranges persist… | Enable Amazon Inspector Lambda code and dependency scanning; add npm audit and pip-audit to the deploy path… |
| SEC07-BP01 | Security | Understand your data classification scheme | No classification scheme for stored GPS, free text, transcripts, contact details, photos and voice… | Classify report fields (e.g., GPS, medical and contact as Restricted) and tag the Reports table and Media… |
| SEC07-BP02 | Security | Apply data protection controls based on data sensitivity | Public status lookup now projects only non-personal fields (get-status.vm:5), but every responder sees all… | Tie controls to classification: restrict detail and media access by team or role, shorten presigned… |
| SEC07-BP04 | Security | Define scalable data lifecycle management | Added: replies/ and transcripts/ expire at 30 days, noncurrent versions at 30 days (stack:83-87), 30-day log… | Define retention per data class: DynamoDB TTL on reports, uploads/ lifecycle expiry, and isolated AWS Backup… |
| SEC08-BP03 | Security | Automate data at rest protection | Added: PITR on both tables, deletion protection and RETAIN on Reports (stack:59-61,74), Media versioning… | Set RETAIN and remove autoDeleteObjects on Media, add AWS Backup plans with Vault Lock, and add Config rules… |
| SEC09-BP03 | Security | Authenticate network communications | Responder routes use the Cognito authorizer (stack:384-387,405-406); AWS calls SigV4; pushes VAPID-signed.… | Issue short-lived anonymous intake credentials (e.g., Cognito identity pool guest access) and add WAF… |
| SEC10-BP02 | Security | Develop incident management plans | No incident management plan in the repository (review/ holds only the WA report and DECISION.md); no… | Write an incident response plan covering data exposure, intake abuse and responder compromise, with roles,… |
| SEC10-BP03 | Security | Develop and test security incident response playbooks | No security playbooks for leaked VAPID key, report flooding, compromised responder account, abused map key… | Write playbooks for those scenarios (revoke Cognito tokens, rotate VAPID and map keys, apply WAF blocks,… |
| SEC11-BP02 | Security | Follow established secure coding guidelines | Improved: schema validation (stack:334-364), prompt-attack guardrail, spotlighting (triage.py:59-64),… | Add multilingual injection cases to guardrail tuning and tests, use presigned POST with… |
| SEC11-BP03 | Security | Automate testing throughout the development and release lifecycle | Synth-time Aspects FS-01..04 fail every deploy on regressions (guardrails/index.ts:26-58); scripted… | Add unit tests, SAST (e.g., Semgrep or Bandit), dependency scanning and cdk-nag, and run them with the… |
| SEC11-BP07 | Security | Deploy software programmatically | CDK deploy with account assertion and synth guardrails, but by hand from a laptop with --require-approval… | Move deploys to a CI/CD pipeline with least-privilege roles, security approval of cdk diff, and a staging… |
| REL01-BP01 | Reliability | Aware of service quotas and constraints | Quotas now designed around: 10-concurrency note (firstsignal-stack.ts:367), lane budgets 4/2 (235-236),… | Document per-dependency quotas (Lambda concurrency, Bedrock RPM/TPM, Polly, Rekognition, API Gateway)… |
| REL01-BP02 | Reliability | Manage service quotas across accounts and regions | Still one account and Region pinned (infra/bin/firstsignal.ts:26); no Service Quotas tracking per… | Track quotas per account and Region with Service Quotas; replicate Lambda concurrency and Bedrock increases… |
| REL01-BP04 | Reliability | Monitor and manage quotas | BedrockThrottling alarm (firstsignal-stack.ts:475) and dashboard concurrency/throttle widgets (487-488)… | Alarm on Service Quotas usage (Lambda ConcurrentExecutions, Bedrock RPM/TPM) at 70-80% of quota; subscribe a… |
| REL01-BP05 | Reliability | Automate quota management | No quota automation: no Quota Monitor or Service Quotas request templates; quotas absent from the CDK app,… | Deploy Quota Monitor for AWS or Service Quotas request templates to track utilization and automate increase… |
| REL02-BP01 | Reliability | Use highly available network connectivity for your workload public endpoints | CloudFront (firstsignal-stack.ts:413-429) and regional API Gateway with stage throttling (302-320) are… | Attach AWS WAF (rate-based plus managed rules) to CloudFront and API Gateway; add a Route 53 custom domain… |
| REL04-BP01 | Reliability | Identify the kind of distributed systems you depend on | Design is accept-then-process (worker.py:1-10) and Bedrock errors are classified (worker.py:43-44), but no… | Document each dependency (Bedrock, Rekognition, Polly, Location, Comprehend/Translate, SNS) as hard or soft… |
| REL05-BP01 | Reliability | Implement graceful degradation to transform applicable hard dependencies into soft dependencies | Bedrock degrades Nova Lite→Nova Micro→rules PROVISIONAL (worker.py:114-127); geocode and guardrail soft; but… | Wrap Rekognition, S3 and Polly calls so failures degrade (triage without photo labels, text-only reply)… |
| REL05-BP02 | Reliability | Throttle requests | Stage throttling 300/600 rps and POST /reports 500/1000 (firstsignal-stack.ts:311-313), worker… | Add WAF rate-based per-IP rules on CloudFront and API Gateway; bound critical-lane admissions per source so… |
| REL05-BP05 | Reliability | Set client timeouts | Bedrock read/connect timeouts set (triage.py:9-11; guard.py:9; language.py:17), but 4×30 s attempts per… | Budget timeouts so all retries across both models fit within the 90 s worker timeout; set explicit timeouts… |
| REL05-BP07 | Reliability | Implement emergency levers | Levers are deploy-time env vars only (models, BEDROCK_MAX_ATTEMPTS: firstsignal-stack.ts:214-219) plus… | Add AppConfig or DynamoDB feature flags for rules-only triage, skipping Rekognition/Polly/translation and… |
| REL06-BP04 | Reliability | Automate responses to alarms | Alarms only notify SNS (firstsignal-stack.ts:454-455); no EventBridge, Lambda or SSM Automation responses.… | Wire ReportsInDLQ and CriticalLaneWaiting alarms to automated actions (DLQ redrive, rules-only triage flag,… |
| REL07-BP01 | Reliability | Use automation when obtaining or scaling resources | Lambda, DynamoDB on-demand, SQS and Pipes scale automatically, but triage is capped at 4+2 workers… | Raise account concurrency and Bedrock quotas, then scale lane MaximumConcurrency with queue depth; reserve… |
| REL07-BP03 | Reliability | Obtain resources upon detection that more resources are needed for a workload | Queues absorb spikes and Lambda scales to lane budgets, but no provisioned concurrency or Bedrock… | Pre-arrange disaster capacity: quota increases, Bedrock provisioned throughput or additional model quota for… |
| REL08-BP01 | Reliability | Use runbooks for standard activities such as deployment | Scripted deploy unchanged (scripts/deploy.ps1) plus README steps; no rollback, incident, DLQ-redrive or… | Write versioned runbooks for deploy, rollback, DLQ redrive, quota increase and surge response alongside the… |
| REL08-BP03 | Reliability | Integrate resilience testing as part of your deployment | CDK Aspects FS-01..FS-03 fail synth on resilience regressions (guardrails/index.ts:27-50; verified via… | Run a short surge plus simulated Bedrock throttling and Polly/Rekognition failure test in a pre-prod stage… |
| REL08-BP04 | Reliability | Deploy using immutable infrastructure | CDK deploys new assets, but Lambdas update $LATEST in place (no versions, aliases or canary); deploy.ps1:24… | Publish Lambda versions with aliases and CodeDeploy canary/linear shifting with alarm rollback; restrict… |
| REL08-BP05 | Reliability | Deploy changes with automation | deploy.ps1 automates build and cdk deploy with synth-time guardrails, but runs manually from a workstation;… | Create a pipeline (CodePipeline or GitHub Actions with OIDC) promoting through staging to prod with tests,… |
| REL09-BP01 | Reliability | Identify and back up all data that needs to be backed up, or reproduce the data from sources | Reports PITR, deletion protection, RETAIN (firstsignal-stack.ts:55-62); PushSubscriptions PITR but DESTROY… | Set RETAIN and disable autoDeleteObjects on Media; include both tables and the Media bucket in an AWS Backup… |
| REL09-BP02 | Reliability | Secure and encrypt backups | PITR backups exist, encrypted with the tables' default AWS-owned keys; no Backup vault, customer-managed KMS… | Use an AWS Backup vault encrypted with a customer-managed KMS key and a restrictive vault access policy;… |
| REL09-BP03 | Reliability | Perform data backup automatically | Continuous PITR on both tables (firstsignal-stack.ts:59,74) and S3 versioning (81) are automatic; no AWS… | Define in CDK an AWS Backup plan (continuous plus daily) for both tables and the Media bucket, with… |
| REL09-BP04 | Reliability | Perform periodic recovery of the data to verify backup integrity and processes | No PITR restore tests or recovery procedures; restored-data validation never exercised. | Schedule AWS Backup restore testing (or scripted PITR restores) and validate restored report data against… |
| REL09-BP05 | Reliability | Implement cyber resilience for backup data | Single account; no logically air-gapped vault, Vault Lock or cross-account copy; deletion protection on… | Copy backups to a logically air-gapped vault or separate account protected with Vault Lock (compliance mode). |
| REL10-BP03 | Reliability | Use bulkhead architectures to limit scope of impact | Critical/standard lanes with separate queues, DLQs and budgets 4/2 (firstsignal-stack.ts:153-164,235-236);… | Reserve concurrency for ReportsApi and WristNotifier and cap Sitrep and Retriage, so triage load cannot… |
| REL11-BP01 | Reliability | Monitor all components of the workload to detect failures | Alarms detect lane age, DLQ depth, intake 5XX, worker errors and Bedrock throttling… | Add a CloudWatch Synthetics canary on POST /reports and status, plus alarms on WristNotifier errors, pipe… |
| REL11-BP02 | Reliability | Fail over to healthy resources | Triage fails over Nova Lite→Nova Micro (separate quota)→rules (worker.py:114-127) with US cross-Region… | Add a CloudFront origin group for the site; plan DR-Region failover for intake (DynamoDB global table, Route… |
| REL11-BP07 | Reliability | Architect your product to meet availability targets and uptime service level agreements (SLAs) | No availability target, SLO or SLA documented; implicit targets only in alarm thresholds… | Define SLOs (e.g., 99.9% of reports durably accepted within 2 s; critical triaged within 2 minutes at 10×… |
| REL12-BP01 | Reliability | Use playbooks to investigate failures | No playbooks for DLQ arrivals, lane backlog, Bedrock throttling or unrouted P1 reports; alarm descriptions… | Write playbooks per alarm (ReportsInDLQ, CriticalLaneWaiting, BedrockThrottling, Intake5xx) with metrics,… |
| REL12-BP04 | Reliability | Test resilience using chaos engineering | No fault-injection experiments; FIS SubscriptionRequired; Surge Lab and injection red team exercise load and… | Inject dependency faults (Bedrock throttling, Polly/Rekognition errors, Lambda throttling) via FIS or… |
| REL12-BP05 | Reliability | Conduct game days regularly | No game days with responders or operators; surge runs are scripted with no exercised alarm response or… | Run periodic disaster-surge game days with responders and on-call, exercising levers, alarms and playbooks. |
| REL13-BP03 | Reliability | Test disaster recovery implementation to validate the implementation | No DR implementation exists to test; no restore or failover tests. | Once DR exists, test restore and failover regularly and record achieved RTO/RPO. |
| REL13-BP05 | Reliability | Automate recovery | CDK can rebuild infrastructure, but env is pinned to us-east-1 (infra/bin/firstsignal.ts:26), with no… | Parameterize the Region in CDK, automate restore from backups and DNS failover (Route 53 health checks or… |
| PERF01-BP01 | Performance Efficiency | Validate requirements align to business needs | v2 accepts 1,200/1,200 at the Harvey-scale surge, but no documented targets; citizen status polling stops at… | Agree throughput and time-to-triage targets with responders, size Lambda and Bedrock quotas to them, and… |
| PERF01-BP04 | Performance Efficiency | Establish criteria for performance degradation alerts and tolerances | Tolerances defined: lane age 120 s/900 s, Bedrock throttles 100/min, 5XX 5/min… | Confirm on-call subscribers, and add alarms on TimeToTriage p95 per lane, API Latency p95, and account-level… |
| PERF03-BP04 | Performance Efficiency | Implement strategies to improve query performance in data store | Scans replaced by byFeed Queries (reports_api.py:26-45; sitrep.py:25; retriage.py:23-24), but the console… | Send since cursors from the console for incremental polling, return paginated deltas, and project only… |
| PERF03-BP05 | Performance Efficiency | Implement data access patterns that utilize caching | CloudFront caches static assets and replies/* audio (firstsignal-stack.ts:413-429); no data caching: every… | Cache the shared responder feed for a few seconds (API Gateway stage cache or a materialized feed item) and… |
| PERF04-BP01 | Performance Efficiency | Understand how networking impacts performance | Unchanged: photos upload at full resolution with no client resize (Report.tsx:121) and are forwarded to Nova… | Downscale and compress photos client-side before upload, code-split the citizen /report route, and test… |
| COST01-BP01 | Cost Optimization | Establish cloud budgets and forecasts | Live: still 0 AWS Budgets; no forecast in README.md or review/DECISION.md, while public POST /reports… | Create an AWS Budgets cost budget scoped to tag project=firstsignal with forecasted-spend alerts at… |
| COST02-BP03 | Cost Optimization | Monitor cost proactively | Live: 0 Budgets, no Cost Anomaly Detection; the 6 alarms are operational only (stack:470-475) and OpsAlarms… | Enable Cost Anomaly Detection (service and tag monitors) plus Bedrock/Polly usage alarms, alerting a… |
| COST05-BP05 | Cost Optimization | Select components for business-value-driven cost optimization | Fixed: Scans→GSI Query (reports_api.py:31-32), moderation acted on (worker.py:102), English heuristic skips… | Make spoken replies opt-in; on re-triage reuse stored labels, translation and audio and cap attempts per… |
| SUS04-BP02 | Sustainability | Select appropriate file formats, compression, and software implementation | CloudFront compression by default; MP3 replies; but routes statically imported into one bundle, no code… | Resize/compress photos client-side (e.g., ≤1600 px JPEG/WebP) before upload; lazy-load Console and Landing… |
| SUS04-BP03 | Sustainability | Implement distributed systems appropriately | Good: async Streams→Pipes→SQS and GetItem status integration without Lambda… | Pass since for delta fetches, back off and jitter citizen polling, or push updates via API Gateway WebSocket… |
| FND01-BP01 | Cloud Foundations | Establish management account and organizational structure | Single standalone account with no AWS Organizations evidence; both stages pinned to that one account… | Create an AWS Organization (or Control Tower landing zone) with a dedicated FirstSignal workload account,… |
| FND01-BP03 | Cloud Foundations | Establish boundaries and scopes for your environments | FirstSignal-Before and FirstSignal-After deploy to the same account (scripts/deploy.ps1:6,25), alongside… | Move FirstSignal into its own accounts (at least non-prod and prod), isolated from other projects' stacks… |
| FND02-BP03 | Cloud Foundations | Employ a centralized identity provider | Human AWS access is a local IAM user, not federated; no IAM Identity Center or external IdP evidence… | Enable IAM Identity Center (account or organization instance) with MFA and least-privilege permission sets;… |
| FND02-BP05 | Cloud Foundations | Grant least privilege access | Workload roles tightened: Bedrock scoped to Nova ARNs (firstsignal-stack.ts:203-206,225), API role… | Limit the deployer to assuming CDK bootstrap roles; narrow remaining broad grants (worker Media read/write,… |
| FND02-BP06 | Cloud Foundations | Define permission guardrails for your organization | No Organizations, so no SCPs or RCPs; no permissions boundaries in the stack; the admin principal can… | In an Organization, apply SCPs (deny CloudTrail/GuardDuty tampering, restrict Regions to us-east-1);… |
| FND02-BP08 | Cloud Foundations | Audit and rotate credentials periodically | Long-lived IAM user access keys still in use (live); no rotation, credential-report process or… | Eliminate long-term keys; until then rotate them at most every 90 days, review the IAM credential report… |
| FND02-BP10 | Cloud Foundations | Establish workload and machine identity federation | Lambdas, Pipes, Scheduler and API Gateway use IAM service roles (firstsignal-stack.ts:167,245,331); no… | When adding CI/CD, use GitHub OIDC federation to a scoped deploy role; never store IAM user keys in… |
| FND03-BP03 | Cloud Foundations | Establish centralized event monitoring and response | Six alarms route to the OpsAlarms topic (firstsignal-stack.ts:449-476), but it has 0 confirmed subscriptions… | Supply opsEmail and confirm an on-call subscription; add EventBridge rules for AWS Health and security… |
| FND04-BP05 | Cloud Foundations | Establish service quota management | Design budgets the 10-concurrency quota (MaxConcurrency 4/2, firstsignal-stack.ts:235-236; 0 throttles, peak… | Request Lambda concurrency and Bedrock RPM increases via Service Quotas before production; alarm on usage… |
| FND04-BP06 | Cloud Foundations | Establish centralized backup standards and mechanisms | PITR on both tables, enforced by FS-03 (guardrails/index.ts:44-50); Reports RETAIN and deletion protection… | Add an AWS Backup plan selected by project tag with a separate vault (Vault Lock), and set RETAIN on the… |
| FND04-BP07 | Cloud Foundations | Establish cross-Region replication and failover capabilities | Single Region us-east-1 pinned (infra/bin/firstsignal.ts:26); no table, bucket or CloudFront origin… | Define RTO/RPO; if justified, add a DynamoDB global table and S3 replication to a second Region with a… |
| FND05-BP01 | Cloud Foundations | Shift compliance checks left with proactive controls | CDK Aspects FS-01..04 fail cdk synth on regressions (guardrails/index.ts:17-59, bin/firstsignal.ts:30),… | Add cdk-nag AwsSolutions or cfn-guard security rules (encryption, MFA, wildcard IAM, secrets in env) to the… |
| FND05-BP03 | Cloud Foundations | Configure audit logging of cloud operations | Still 0 CloudTrail trails (live); only the default 90-day management event history; no data events and no… | Create a multi-Region CloudTrail trail to an encrypted, access-restricted S3 bucket with log-file… |
| FND05-BP07 | Cloud Foundations | Implement threat detection mechanisms | GuardDuty still SubscriptionRequired; no account threat detection while long-lived admin keys exist. The… | Upgrade the account plan and enable GuardDuty (including Lambda and S3 protection) with findings routed to a… |
| FND05-BP11 | Cloud Foundations | Establish encryption and key management standards | Default encryption only (AWS-owned DynamoDB keys, SSE-S3), TLS enforced on buckets and queues; no KMS CMKs;… | Move the VAPID private key to Secrets Manager; adopt a KMS standard (CMKs for sensitive tables, buckets,… |
| FND06-BP03 | Cloud Foundations | Configure billing and cost management tools | No AWS Budgets or anomaly monitor codified or evidenced (v1 live: 0); unauthenticated POST /reports… | Create monthly cost and credit budgets with email alerts, a project-tag budget, and a Cost Anomaly Detection… |
| FND07-BP02 | Cloud Foundations | Implement centralized network protection controls | Still 0 WAF web ACLs (REGIONAL and CLOUDFRONT); only API stage throttling (firstsignal-stack.ts:311-313)… | Attach AWS WAF web ACLs with managed rule groups and rate-based rules to the CloudFront distribution and the… |

## Low Risk Findings

| ID | Pillar | Title | Recommendation |
|----|--------|-------|----------------|
| OPS01-BP04 | Operational Excellence | Develop distributed tracing | Instrument boto3 with ADOT or the X-Ray SDK, annotate traces with reportId, and carry trace context in the SQS message… |
| OPS02-BP01 | Operational Excellence | Develop key performance indicators | Agree documented KPI targets with responders (0 critical lost, P1 alert p95, routed ratio) and emit alert latency and… |
| OPS02-BP03 | Operational Excellence | Regularly analyze workload metrics | Hold a weekly metrics review against KPI targets and add CloudWatch anomaly detection on intake 5XX, lane age and… |
| OPS02-BP04 | Operational Excellence | Regularly analyze workload logs | Define saved Logs Insights queries in CDK (failed triage by error, guardrail interventions, push failures), add metric… |
| OPS02-BP05 | Operational Excellence | Regularly analyze workload traces | Enable X-Ray Insights and groups for intake and triage, and review the trace map and slow segments routinely and after… |
| OPS02-BP06 | Operational Excellence | Augment observability with AI assistants | Enable CloudWatch investigations for the alarms and use AI assistants to correlate telemetry during incidents;… |
| OPS03-BP03 | Operational Excellence | Implement practices to improve code quality | Add ruff, eslint, cdk-nag and dependency scanning in pre-commit and CI; require pull-request peer review. |
| OPS03-BP05 | Operational Excellence | Design for efficient patch management | Enable Dependabot and Inspector Lambda scanning, pin boto3 in a layer, and subscribe to AWS Health runtime-deprecation… |
| OPS05-BP03 | Operational Excellence | Create support plans for production workloads | Before production, move to a paid plan with Business Support+ and document how to open and escalate quota and Bedrock… |
| OPS06-BP02 | Operational Excellence | Automate responses to events | Automate DLQ redrive after root-cause checks, wire alarms to actions (shed sitrep and console load, page on-call), and… |
| OPS07-BP01 | Operational Excellence | Perform post-incident analysis | Adopt a post-incident (COE) template covering timeline, root cause, KPI impact and owned actions; apply it to real… |
| OPS07-BP03 | Operational Excellence | Perform knowledge management | Update the README to the v2 architecture, add an ops docs folder with ADRs and runbooks, and update docs in the same… |
| SEC01-BP07 | Security | Evaluate and implement new security services and features regularly | Set a quarterly security-feature review; evaluate Cognito threat protection, Guardrails sensitive-information filters… |
| SEC02-BP04 | Security | Rely on a centralized identity provider for users and machines | Federate the user pool with responder agencies' IdP (SAML or OIDC) and use IAM Identity Center for human AWS access. |
| SEC03-BP01 | Security | Grant least privilege access in workload components | Restrict worker S3 access to uploads/ read and replies/ write prefixes; grant ReportsApi only Query, GetItem and… |
| SEC03-BP02 | Security | Use scalable and centralized permissions management in your workload | Define an authorization model (team, role) and enforce it via Cognito groups or Amazon Verified Permissions,… |
| SEC03-BP03 | Security | Analyze public and cross-account access | Enable IAM Access Analyzer (external and unused access); document the intentional public endpoints and re-review them… |
| SEC06-BP04 | Security | Validate software integrity | Configure AWS Signer with a Lambda CodeSigningConfig and build signed artifacts in an automated pipeline. |
| SEC06-BP05 | Security | Automate compute protection | Enable Inspector and GuardDuty Lambda Protection once the account subscription allows; automate dependency-update pull… |
| SEC07-BP03 | Security | Automate identification and classification | Enable Amazon Macie on the Media bucket and add Bedrock Guardrails sensitive-information filters to flag reports… |
| SEC08-BP01 | Security | Implement secure key management | Use customer-managed KMS keys for Reports, Media and the P1 topic, with key policies limited to workload roles and… |
| SEC08-BP02 | Security | Enforce encryption at rest | Enable SSE-KMS on the P1Alerts and OpsAlarms topics and add a synth Aspect or cdk-nag check that enforces encryption… |
| SEC08-BP04 | Security | Enforce access control | Scope responder reads by team and cut presigned GET expiry to minutes; keep key-prefix validation in the request model. |
| SEC09-BP02 | Security | Enforce encryption in transit | Use a custom domain with an ACM certificate and the TLSv1.2_2021 security policy on CloudFront. |
| SEC10-BP04 | Security | Run simulations | Run a tabletop exercise per playbook, then a game day (e.g., a simulated report flood or credential leak) before… |
| SEC10-BP05 | Security | Establish a framework for learning from incidents | Adopt a blameless post-incident review template that tracks root causes and security actions to closure. |
| SEC11-BP04 | Security | Perform regular penetration testing | Before handling real reports, run an authorised penetration test of the intake API, uploads, Cognito sign-in and… |
| SEC11-BP06 | Security | Centralize services for packages and dependencies | Proxy npm and PyPI through AWS CodeArtifact with an upstream allow-list, and pin approved versions. |
| REL03-BP03 | Reliability | Provide service contracts per API | Export and publish the OpenAPI definition; add request models/validators to /uploads, PATCH /reports/{id} and… |
| REL04-BP03 | Reliability | Do constant work | Send since cursors (or serve a periodically materialized snapshot) so each console poll does fixed-size work; keep… |
| REL05-BP03 | Reliability | Control and limit retry calls | Track re-triage attempts per report and stop after N, sending to DLQ; add jitter and backoff to citizen status polling… |
| REL05-BP04 | Reliability | Fail fast and limit queues | Define maximum backlog per lane; when exceeded, defer enrichments (photo, audio) and degrade standard lane to rules… |
| REL06-BP01 | Reliability | Monitor all components for the workload (Generation) | Enable a CloudTrail trail, CloudFront standard logs and Bedrock model invocation logging; emit structured logs from… |
| REL06-BP02 | Reliability | Define and calculate metrics (Aggregation) | Set the Lane dimension from the stored lane attribute; add intake-success and P1-routed-ratio metrics (metric filters… |
| REL06-BP05 | Reliability | Analyze logs | Adopt structured JSON logging with reportId in every function; save Logs Insights queries for failed triage, DLQ… |
| REL06-BP06 | Reliability | Regularly review monitoring scope and metrics | Review metrics, alarms and dashboards against SLOs after each surge run, incident and quarter; record changes. |
| REL06-BP07 | Reliability | Monitor end-to-end tracing of requests through your system | Annotate traces and all logs with reportId (Powertools Tracer/Logger) so accept, triage and notify can be stitched… |
| REL11-BP04 | Reliability | Rely on the data plane and not the control plane during recovery | Keep runtime levers in data-plane stores (AppConfig or DynamoDB flags) and pre-provision capacity so recovery avoids… |
| REL11-BP05 | Reliability | Use static stability to prevent bimodal behavior | Send P1 alerts in degraded mode too (flagged provisional), and reserve capacity so responder paths behave the same… |
| REL12-BP02 | Reliability | Perform post-incident analysis | Adopt a correction-of-error template (impact, timeline, five whys, actions, owners) for incidents and game days; track… |
| REL13-BP04 | Reliability | Manage configuration drift at the DR site or Region | Deploy any DR Region from the same CDK app; enable AWS Config and CloudFormation drift detection; avoid hotswap on… |
| PERF01-BP02 | Performance Efficiency | Evaluate the trade-offs between performance and other non-functional requirements | Record the accepted triage-latency cost of persist-first and guardrail checks in an ADR, with a bound that triggers a… |
| PERF01-BP03 | Performance Efficiency | Derive and establish KPIs that validate adherence to your performance requirements | Document KPI targets per lane and emit accept-to-alert latency (alertedAtMs) and P1-routed ratio as metrics alongside… |
| PERF02-BP02 | Performance Efficiency | Collect compute-related metrics | Patch boto3 with ADOT or the X-Ray SDK for per-dependency subsegments, emit per-step latency (Rekognition, guardrail,… |
| PERF02-BP03 | Performance Efficiency | Configure and right-size compute resources | Run AWS Lambda Power Tuning on the worker, ReportsApi and Sitrep, and set memory and timeouts from measured duration… |
| PERF03-BP02 | Performance Efficiency | Evaluate available configuration options for data store | Shard the feed key by day or team bucket, project only feed attributes into byFeed, add TTL for aged reports, and… |
| PERF03-BP03 | Performance Efficiency | Collect and record data store performance metrics | Add DynamoDB latency, consumed capacity and throttle metrics (table and GSI) to the dashboard and surge snapshot;… |
| PERF04-BP05 | Performance Efficiency | Choose network protocols to improve performance | Push feed deltas and citizen status over API Gateway WebSocket or AppSync subscriptions; enable HTTP/3 on CloudFront… |
| PERF04-BP07 | Performance Efficiency | Optimize network configuration based on metrics | Enable CloudFront standard logs and CloudWatch RUM on /report; compare API Gateway Latency with IntegrationLatency to… |
| PERF05-BP02 | Performance Efficiency | Evaluate your workload performance | Extend Surge Lab to model citizen status polling and concurrent responder consoles, verifying the 300 rps default… |
| PERF05-BP03 | Performance Efficiency | Use automation to proactively remediate performance-related issues | Wire throttle and lane-age alarms to automated actions, such as pausing sitrep or slowing console polling, with… |
| PERF05-BP04 | Performance Efficiency | Keep your workload and services up-to-date | Periodically benchmark newer Nova model generations and Lambda runtimes with Surge Lab and the injection suite; add… |
| PERF05-BP05 | Performance Efficiency | Review metrics at regular intervals | Hold a regular metrics review, and one after each surge test or incident, against KPI targets, tracking trends and… |
| COST01-BP02 | Cost Optimization | Implement goals and targets | Set a cost-per-report target and an idle-month ceiling; track both monthly in Cost Explorer against a budget. |
| COST01-BP03 | Cost Optimization | Track project lifecycle | Add owner and expiry tags per stage; record lifecycle milestones and destroy the superseded 'before' stage once the… |
| COST01-BP04 | Cost Optimization | Keep up-to-date with new service releases | Run a quarterly What's New and pricing check (Bedrock prompt caching, newer Nova models, service tiers) and log… |
| COST02-BP01 | Cost Optimization | Implement granular resource tagging for workload cost allocation | Activate project/stage as cost allocation tags, add component tags, and use tagged Bedrock application inference… |
| COST02-BP02 | Cost Optimization | Allocate costs based on workload metrics and business outcomes | Emit tokens, AI calls and Polly characters per report as EMF metrics; join with tagged CUR data to report cost per… |
| COST03-BP01 | Cost Optimization | Track resources over their lifetime | Enable AWS Config (or Resource Explorer) and a CloudTrail trail; periodically check stack drift and resources outside… |
| COST03-BP02 | Cost Optimization | Implement efficient resource lifecycle management | Adopt a short decommission checklist (confirm unused, export data, disable deletion protection, destroy) and schedule… |
| COST03-BP03 | Cost Optimization | Enforce data retention policies | Write a retention policy; add expiry for uploads/ photos and voice notes, abort incomplete multipart uploads, and a… |
| COST04-BP01 | Cost Optimization | Define network and data transfer infrastructure costs | Document transfer paths (CloudFront egress, API responses, presigned S3 GETs, status polling) and expected cost per… |
| COST04-BP02 | Cost Optimization | Perform data transfer modeling | Model bytes per report and per console-hour at Harvey scale using Surge Lab runs, including status-polling traffic. |
| COST04-BP03 | Cost Optimization | Optimize services to reduce data transfer costs | Pass `since` for incremental console polls and resize/compress photos client-side to cut egress, Lambda reads and Nova… |
| COST05-BP01 | Cost Optimization | Identify workload requirements for cost | Document prioritized requirements (report durability, triage latency, cost ceiling per disaster day) to steer service… |
| COST05-BP02 | Cost Optimization | Analyze all components of the workload | Break down per-report cost by service in Cost Explorer; target the largest drivers (likely Polly neural and… |
| COST05-BP06 | Cost Optimization | Perform continuous cost analysis | Add Bedrock token counts and per-service cost to Surge Lab outputs; review cost per run alongside reliability results. |
| COST06-BP01 | Cost Optimization | Perform cost modeling | Build a per-report × volume cost model (idle, normal, 7× surge) and validate it against billed Surge Lab runs. |
| COST06-BP02 | Cost Optimization | Select resource type, size, and number based on data | Run Lambda Power Tuning or Compute Optimizer for the worker, ReportsApi and Sitrep, and right-size memory from… |
| COST09-BP01 | Cost Optimization | Develop a workload review process | Define a lightweight quarterly cost review plus triggers (post-surge, model change), with an owner and recorded… |
| COST09-BP02 | Cost Optimization | Continuously review and optimize the workload | After each surge run, review top cost drivers from tagged billing data and ship one optimization (photo resize,… |
| COST10-BP01 | Cost Optimization | Perform automation for operations | Add a cost-hygiene Aspect (e.g., fail synth on buckets without lifecycle) and a pipeline with scheduled teardown of… |
| COST10-BP02 | Cost Optimization | Use generative AI services and solutions for efficiency | Once tags are active, use an AI assistant for monthly natural-language cost reviews, with human approval of any change. |
| SUS01-BP01 | Sustainability | Understand your resource usage efficiency | Emit Bedrock input/output tokens and Lambda GB-seconds per triaged report as EMF metrics; track RUE trends per surge… |
| SUS01-BP02 | Sustainability | Create dashboards to combine resource usage efficiency and environmental impact data | Add RUE widgets (tokens and GB-seconds per triaged report) and review them monthly alongside account emissions from… |
| SUS01-BP03 | Sustainability | Select Regions that align to your sustainability goals | Document Region rationale; compare US Regions offering Nova on latency to Gulf Coast users and grid carbon data before… |
| SUS02-BP02 | Sustainability | Provision development, build, and test resources dynamically | Deploy an ephemeral stage per Surge Lab run with a non-retained table and cdk destroy afterwards; keep RETAIN for the… |
| SUS02-BP03 | Sustainability | Match resource use to business need | Right-size memory with AWS Lambda Power Tuning or Compute Optimizer; synthesize reply audio only when requested or… |
| SUS03-BP01 | Sustainability | Optimize workloads for high resource usage efficiency | Pass since for delta fetches and back off polling when idle or hidden; cache sitrep output until reports change. |
| SUS03-BP03 | Sustainability | Use the most resource-efficient computational approach | Benchmark Nova Lite against Pro for sitrep; cache sitrep until data changes; drop DetectLabels if Nova vision alone… |
| SUS04-BP01 | Sustainability | Eliminate unnecessary data | Define a retention policy: add DynamoDB TTL for synthetic runId test data and expire uploads/ after the incident… |
| FND01-BP04 | Cloud Foundations | Establish a strategy for experimental and temporary environments | Use a sandbox account with budget alerts for experiments and surge tests; tag stacks with owner and expiry date for… |
| FND02-BP07 | Cloud Foundations | Implement data perimeter controls to help prevent unintended access | Add identity and resource perimeter conditions (aws:PrincipalOrgID, aws:ResourceAccount) via bucket policies and RCPs… |
| FND02-BP09 | Cloud Foundations | Establish a process to continually review and refine permissions | Enable an IAM Access Analyzer unused-access analyzer and review its findings at each release, alongside periodic… |
| FND03-BP01 | Cloud Foundations | Define observability standards and policies | Document the baseline (retention, structured logs, tracing, standard alarms, invocation logging) as an organization… |
| FND04-BP01 | Cloud Foundations | Implement standardized attribution policies | Define required tag keys (project, stage, owner, data-classification) and enforce them with tag policies or a CDK… |
| FND04-BP02 | Cloud Foundations | Establish an organization view of cloud inventory and dependencies | Enable an AWS Config recorder and AWS Resource Explorer for an account-wide inventory, filtered by the project tag. |
| FND04-BP04 | Cloud Foundations | Implement mechanisms for patch management | Add Dependabot or scheduled npm audit/pip-audit for services and web; track Lambda runtime deprecations through AWS… |
| FND04-BP08 | Cloud Foundations | Establish resilience testing tooling | Run surge tests in a dedicated test account; enable AWS FIS for fault-injection experiments on Lambda, SQS and Bedrock… |
| FND05-BP04 | Cloud Foundations | Configure standardized locations for logs, traces, and metrics | Send CloudFront and S3 access logs and Bedrock invocation logs to a dedicated log bucket; centralize in a log-archive… |
| FND05-BP05 | Cloud Foundations | Maintain an auditable cloud inventory record | Enable AWS Config recording in us-east-1 with delivery to an S3 log bucket. |
| FND05-BP06 | Cloud Foundations | Remediate non-compliant resources | Enable Config managed rules or a conformance pack and Security Hub when available; auto-remediate high-severity rules… |
| FND05-BP08 | Cloud Foundations | Employ vulnerability and patch management controls | Enable Amazon Inspector Lambda scanning; add npm audit and pip-audit steps to scripts/deploy.ps1. |
| FND05-BP09 | Cloud Foundations | Establish security tooling for investigating incidents | After enabling CloudTrail, set up CloudTrail Lake or Athena tables for queries and document an investigation runbook. |
| FND05-BP10 | Cloud Foundations | Prepare forensic capabilities | Retain Media and logs on stack deletion, keep logs in a separate log-archive account, and document capture of Lambda… |
| FND06-BP02 | Cloud Foundations | Standardize cost attribution categories | Activate project and stage as cost allocation tags; define a Cost Category per project for the shared account. |

## Cross-Pillar Trade-offs

| Trade-off | Pillars | Resolution |
|---|---|---|
| Storage-first acceptance makes standard-lane triage asynchronous (p95 213 s during the surge) | REL ↔ PERF | Accepted: durability first. Every report is visible as RECEIVED within 0.7 s. Extend citizen polling past the drain time. |
| Keyword routing improves critical latency but enlarges the attack surface of the critical lane | REL ↔ SEC | Add WAF rate limits; give REVIEW reports their own lane; monitor critical-lane share. |
| Fail-open guardrail keeps triage moving but lets attacks through during an outage | SEC ↔ REL | Fail closed to REVIEW for non-toggle reports only. |
| Re-triage heals provisional reports but re-spends paid calls | REL ↔ COST | Cache Rekognition and Polly results; re-triage only the model step. |
| Raising quotas and provisioned capacity adds headroom but costs money | REL ↔ COST | Request the increase; keep consumption on demand. |

## Prioritize Improvements: Eisenhower Matrix

| Quadrant | Action | Findings |
|----------|--------|----------|
| **Do First** (High Importance, Low Effort) | Implement immediately | OPS06-BP03 / REL06-BP03 (subscribe on-call to OpsAlarms) · GENSEC04-BP02 (fail closed to REVIEW; escape delimiters) · REL11-BP03 (retry routing after the update) · REL05-BP01 (catch Rekognition and Polly errors) · REL01-BP06 / FND04-BP05 (quota increase requests) |
| **Plan** (High Importance, High Effort) | Schedule in the roadmap | RC-5 tests, CI/CD and rollback (OPS03-BP02, OPS04-BP02, REL08-BP02) · RC-3 DR pilot light (REL13-BP01/02, REL10-BP01) · SEC05-BP03 WAF · GENSEC02-BP01 output guardrail |
| **Delegate** (Low Importance, Low Effort) | Batch and assign | VAPID key to Secrets Manager · Cognito MFA · CSP header · budgets and anomaly detection · EMF lane label fix · status polling window |
| **Defer** (Low Importance, High Effort) | Revisit next iteration | Multi-account landing zone · active-active multi-Region · WebSocket push to the console |

### Solution Characteristics

| Item | SMART goal | Owner |
|---|---|---|
| On-call subscription | A staged CriticalLaneWaiting breach reaches a human within 2 minutes | SRE |
| Fail-closed guardrail | The 12-attack corpus is auto-dispatched at most 0 times; the 4 controls are unaffected | Security |
| Tests and CI | Every merge runs unit tests plus a 100-report surge with critical recall ≥ 95% and 0 lost | App lead |
| DR pilot light | RPO ≤ 1 min and RTO ≤ 30 min, proven by a game day | Platform |

## Prioritized Remediation Plan

### Quick Wins (< 1 week): the "Do First" quadrant

| Finding | Action | SMART Goal | Owner Suggestion | Effort |
|---------|--------|-----------|-----------------|--------|
| OPS06-BP03, REL06-BP03 | Require `opsEmail` (or a Chatbot channel) at deploy; confirm the subscription | 100% of alarms have at least one confirmed recipient | SRE | XS |
| GENSEC04-BP02 | Fail closed to REVIEW when the guardrail errors; escape the citizen-report tags | 0 auto-dispatched injection attacks in the corpus | Security | S |
| REL11-BP03 | Make routing and SNS idempotent and retryable (outbox flag in the item) | 100% of in-zone P1 reports routed | App dev | S |
| REL05-BP01 | Wrap Rekognition and Polly so their failure degrades rather than fails | 0 triage failures from optional enrichments | App dev | S |
| REL01-BP06 | Request Lambda concurrency of 100 or more and higher Bedrock RPM | Peak utilisation under 50% of quota | Platform | XS |

### Foundation (1–4 weeks): the "Plan" quadrant

| Finding | Action | Phases | Effort | Dependencies |
|---------|--------|--------|--------|--------------|
| OPS03-BP02, OPS04-BP02, REL08-BP02 | Tests plus a CodePipeline or GitHub Actions pipeline with a surge gate and CodeDeploy rollback | Tests → pipeline → canary | M–H | — |
| SEC05-BP03 | WAF on API Gateway and CloudFront (rate-based rules, Bot Control) | Count → block | M | — |
| GENSEC02-BP01 | Output guardrail; human-reviewed pre-translated guidance | — | M | — |

### Strategic (1–3 months): the "Plan" quadrant (complex)

| Finding | Action | Phases | Effort | Dependencies |
|---------|--------|--------|--------|--------------|
| REL13-BP01, REL13-BP02, REL10-BP01 | Objectives, then a pilot light in a second Region, then a game day | 3 | H | Pipeline |
| FND02-BP02 | IAM Identity Center with short-term credentials; a dedicated workload account | 2 | H | Account owner |

### Delegate (batch and assign): the "Delegate" quadrant

| Finding | Action | Owner Suggestion | Effort |
|---------|--------|-----------------|--------|
| SEC secrets / identity rows | VAPID key to Secrets Manager; Cognito MFA; CSP header | Any dev | S |
| COST01-BP01, COST02-BP03 | Budgets and Cost Anomaly Detection | Any dev | XS |
| REL06-BP02 | Fix the EMF `Lane` dimension to use the stored lane | Any dev | XS |

### Deferred: Revisit Next Iteration

These wait until the quick wins and pipeline exist:
- Active-active multi-Region
- A multi-account landing zone
- WebSocket push to the console

## Next Steps

1. Subscribe an on-call recipient to OpsAlarms, and make the deploy fail without one.
2. Make the guardrail fail closed to REVIEW, and escape the delimiter tags.
3. Make geofence routing and SNS retryable after the conditional update.
4. Catch Rekognition and Polly errors so optional enrichments degrade rather than fail.
5. Request quota headroom (Lambda concurrency, Bedrock RPM) and alarm on usage.

---

Would you like me to:

- Deep-dive into a specific pillar with expanded analysis?
- Generate IaC templates to remediate a specific finding?
- Create a migration plan for a specific architectural change?
- Compare your workload against a specific WA Lens in detail?
- Generate automated checks (Config rules, custom metrics) for ongoing compliance?
- Produce a WA Tool import for tracking in the AWS console?
