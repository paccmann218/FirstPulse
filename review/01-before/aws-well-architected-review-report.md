# Well-Architected Review: FirstSignal (v1, stack FirstSignal-Before)

> **Classification: CONFIDENTIAL.** This report contains sensitive infrastructure details and unremediated security findings. Restrict distribution to authorized personnel. Do not post it to broadly visible channels or ticketing systems without explicit approval.

**About this review:**
- **Skill:** produced by the Agent Toolkit for AWS `aws-well-architected-review` skill (plugin `aws-core` 1.1.0), running in Claude Code. Invoked with *"Use the Well-Architected Review skill of Agent Toolkit to review this project."*
- **Mode:** full review across all pillars, plus the Generative AI Lens.
- **Scope:** read-only. Covers the repository at tag `v1.0-before-review` and the live CloudFormation stack `FirstSignal-Before`, account 889081505556, us-east-1.

## Coverage Audit

- BPs evaluated: **261 / 261**
- Framework version source: live documentation via ACQUIRE_CORPUS
- Corpus provenance: `https://docs.aws.amazon.com/wellarchitected/latest/framework/toc-contents.json`, retrieved 2026-11-28T15:23:38Z.
  - The index was reached through the AWS MCP `aws___read_documentation` tool (34,791 chars) and parsed from the same HTTPS document.
  - 261/261 BP IDs were cross-checked against the raw index.
- Pillars: **7** (six framework pillars plus Cloud Foundations, which is scored separately) · Questions: **57** · Best practices: **261**
- Status distribution: **22** Implemented, **101** Partially Implemented, **107** Not Implemented, **19** Not Applicable, **12** Cannot Determine
- Lens: Generative AI Lens, `https://docs.aws.amazon.com/wellarchitected/latest/generative-ai-lens/toc-contents.json`, retrieved 2026-11-28T15:24:31Z.
  - **51 / 51** lens BPs evaluated: 8 Implemented, 20 Partially Implemented, 8 Not Implemented, 15 Not Applicable.
- Method:
  - One scoped assessment pass per pillar against the frozen manifest, run in parallel.
  - The passes were merged verbatim into the Full BP Ledger.
  - A coverage validator confirmed every pillar's BP set equals its manifest set.
- **Review Integrity:**
  - Complete: every manifest BP has exactly one status.
  - Canonical IDs only.
  - Live account evidence was gathered read-only, as IAM user `naomii` in account 889081505556. Identity was verified before every inventory call.
  - No project files or AWS resources were modified.

## Executive Summary

- **Date:** 2026-11-28
- **Workload:** FirstSignal, AI-triaged disaster distress reporting.
  - Citizens report emergencies in any language with text, photo and location.
  - Amazon Bedrock (Nova) triages each report.
  - Amazon Location Service routes it to a rescue team's geofence.
  - Web Push alerts the team's phone and Galaxy Watch.
- **Business Criticality:** **Critical** by intended use (life-safety intake during disasters). Currently a single-stage prototype with synthetic data.
- **Lens Applied:** Generative AI Lens, on top of the full framework review.
- **Packages Analyzed:**
  - `infra/` (AWS CDK, TypeScript)
  - `services/py/` (6 Python Lambdas)
  - `services/notifier/` (Node.js Lambda)
  - `web/` (React PWA)
  - `scripts/`
  - `tools/surge/` (load-test tooling)
  - `evidence/before/` (measured runs)
  - The live stack `FirstSignal-Before` (91 resources)
- **Questions Assessed:** 57/57, per the live documentation.
- **Findings:** **5 Critical, 36 High, 98 Medium, 69 Low** (framework pillars). The Generative AI Lens adds 3 Critical, 3 High, 10 Medium and 12 Low.
- **Overall Maturity:** **2.4 / 5 (Developing).**
  - **Strong:**
    - The AI triage is high quality: 98.1% of critical reports that were stored were rated P1/P2.
    - The stack is fully serverless and managed.
    - Measured load testing exists.
  - **Weak:** the intake architecture is not surge-safe. In the repository's own Harvey-scale test, it **lost 772 of 1,200 reports (64%), including 181 of 288 life-threatening reports**, and no alarm fired.

**The one thing to fix first:** make intake *storage-first and surge-absorbing*:
1. Accept and durably persist every report before any AI call.
2. Make intake idempotent on the client's `clientReportId`.
3. Buffer the triage work and drain it at the rate the quotas allow.
4. Degrade gracefully when Bedrock is throttled.

One architectural change closes the five Critical findings (REL01-BP03, REL04-BP02, REL05-BP01, PERF02-BP04, plus GENOPS02-BP03, GENREL01-BP01 and GENREL03-BP01 in the lens) and about 15 High findings. It can be validated by replaying the identical surge test.

## Architecture Overview

```plantuml
@startuml FirstSignal-v1
!pragma layout smetana
skinparam shadowing false
skinparam defaultFontName Arial
skinparam rectangle { RoundCorner 12 }
title FirstSignal v1 (stack FirstSignal-Before, us-east-1, account 889081505556)

actor "Citizen\n(any phone, any language)" as citizen
actor "Responder\n(console + Galaxy Watch via phone)" as responder

rectangle "Public internet (untrusted)" #FFF7F0 {
  node "CloudFront (OAC, default cert, no WAF)" as cf
}
rectangle "AWS account 889081505556 / us-east-1 (single Region, single stage)" #F5F7FB {
  storage "S3 Site (SPA + config.json)" as site
  node "API Gateway REST 'prod'\nno WAF · no stage throttling · no access logs" as apigw
  rectangle "Lambda (account concurrency limit = 10)" #FDECEA {
    component "Intake (sync pipeline, 29 s)" as intake
    component "Uploads (presign PUT)" as uploads
    component "ReportsApi (Scan)" as rapi
    component "Sitrep" as sitrep
    component "PushSubscribe" as psub
    component "WristNotifier (Node)" as notifier
  }
  database "DynamoDB Reports\n(PITR off)" as ddb
  database "DynamoDB PushSubscriptions" as subs
  storage "S3 Media (photos, voice, replies)" as media
  cloud "Amazon Bedrock\nNova Lite (triage) · Nova Micro (lang) · Nova Pro (sitrep)\nno Guardrails · 200/200/25 RPM" as bedrock
  cloud "Rekognition · Polly" as ai
  cloud "Comprehend · Translate · Transcribe\n(SubscriptionRequired → Nova fallback)" as nat
  cloud "Location Service\nPlaces (reverse geocode) · Geofences · Maps key" as loc
  queue "EventBridge rule\n(geofence ENTER)" as eb
  queue "SNS P1Alerts (0 subscribers)" as sns
  node "Cognito user pool (MFA off)" as cognito
}
cloud "Web Push service\n(FCM) → Android → Watch" as push

citizen --> cf : HTTPS
responder --> cf : HTTPS
cf --> site : OAC
citizen --> apigw : POST /reports, /uploads (public)
citizen --> media : PUT presigned
responder --> cognito : USER_PASSWORD_AUTH
responder --> apigw : GET/PATCH /reports, /sitrep (JWT)
apigw --> intake
apigw --> uploads
apigw --> rapi
apigw --> sitrep
apigw --> psub
intake --> nat : try
intake --> bedrock : language + triage + reply (sync)
intake --> ai : labels, moderation, speech
intake --> loc : reverse geocode, evaluate geofences
intake --> ddb : PutItem (only after all AI calls)
intake --> sns : P1
intake --> media
loc --> eb : ENTER events
eb --> notifier
notifier --> ddb
notifier --> subs
notifier --> push
rapi --> ddb : full Scan every 4 s per console
sitrep --> ddb
sitrep --> bedrock
psub --> subs
@enduml
```

### Request path (v1, synchronous)

1. The citizen sends `POST /reports`, which is public and goes through API Gateway to the `Intake` Lambda (29 s timeout).
2. Inside the request, `Intake` runs the following in sequence:
   - Comprehend and Translate. Both return SubscriptionRequired in this account, so Nova Micro handles them.
   - Rekognition labels and moderation.
   - Bedrock Nova Lite triage, via a forced tool call.
   - Location reverse geocoding.
3. **Only then** does it run DynamoDB `PutItem` (`services/py/intake.py:97`).
4. Next comes Location `BatchEvaluateGeofences`. The resulting ENTER events go to EventBridge, then to the `WristNotifier`, then by Web Push to the phone and watch.
5. Finally: SNS for P1, then the reply translation and Polly audio.

### Shared limits

- Every Lambda shares the **account concurrency limit of 10**.
- Bedrock calls are capped at **200 RPM** for Nova Lite and Nova Micro.

### Responders

- Responders sign in with Cognito, using USER_PASSWORD_AUTH.
- Their console polls `GET /reports` every 4 s. Each poll is a full DynamoDB Scan.

### Trust boundaries

- The public internet reaches CloudFront and the API's public routes.
- Responder routes require a Cognito JWT.
- Every service runs in a single AWS account and a single Region.

## Pillar Scorecard

Scores are derived from the ledger as `1 + 4 × (Implemented + 0.5 × Partially Implemented) ÷ applicable BPs`. Not Applicable and Cannot Determine are excluded. Using this formula keeps before and after reviews comparable. Cloud Foundations is scored separately and is not included in Overall Maturity.

| Pillar | Score (1-5) | Questions Assessed | Key Strength | Key Gap |
|--------|-------------|-------------------|--------------|---------|
| Operational Excellence | **2.0** | 7/7 | All infrastructure in CDK; account-pinned scripted deploy; reproducible Surge Lab with outcome KPIs | 0 alarms, no structured logs or metrics, no on-call (SNS topic has 0 subscribers), no automated tests |
| Security | **2.4** | 11/11 | Private S3 with OAC and enforceSSL; Cognito-protected responder API; managed runtimes; scoped CDK grants | Public intake and upload with no WAF or throttling; no CloudTrail or access logs; MFA off; Web Push private key in plaintext Lambda env; `Resource: *` for AI actions |
| Reliability | **2.1** | 13/13 | Serverless multi-AZ managed services; stateless functions; load tested at disaster scale | Synchronous coupled intake **loses 64% of reports at surge**; no idempotency, retry policy, bulkheads, PITR, backups, DR or SLOs |
| Performance Efficiency | **2.9** | 5/5 | Fit-for-purpose data stores; CloudFront; tiered Nova models; measured latency | Scaling ceilings (Lambda 10, Bedrock 200 RPM) not addressed; full-table Scan polled every 4 s; no performance targets or alarms |
| Cost Optimization | **2.7** | 10/10 | Pay-per-use serverless; on-demand capacity; small models with token caps; optional Polly | No budgets or anomaly detection; unbounded log, S3 and table retention; unauthenticated routes drive paid AI usage; no cost-per-report metric |
| Sustainability | **2.2** | 4/4 | Scale-to-zero serverless; managed services | Wasted work from re-taps and failed requests (2.54 attempts per citizen); polling scans; unlimited retention; x86 rather than Graviton |
| *Cloud Foundations (separate)* | *1.7* | 7/7 | Account- and Region-pinned IaC; resource tagging | Long-lived AdministratorAccess IAM user keys; no CloudTrail, GuardDuty, Config, Backup or Budgets; shared account; quotas unmanaged |
| **Overall Maturity (6 pillars)** | **2.4** | 50/50 | | |
| *Generative AI Lens* | *3.0* | 29/29 | Tiered models per task; forced enum schema at temperature 0; vetted static safety text; cross-Region inference profiles | No guardrails or prompt-attack filtering; no invocation logging; overload and failure handling loses reports |

## Per-Question Assessment

The status for each question is derived from its BPs. If every applicable BP is Implemented, the question is Implemented. If every applicable BP is Not Implemented, the question is Not Implemented. Any other mix is Partially Implemented. The risk shown is the highest risk among the question's BPs.

| ID | Question | Status | Risk Level | Key Evidence |
|----|----------|--------|------------|--------------|
| OPS01 | Observe from multiple perspectives | Partially Implemented | High | Python handlers emit no logs or metrics; the only app log line is services/notifier/index.mjs:62. Token usage computed at triage.py:85-86 is |
| OPS02 | Derive essential insights | Partially Implemented | Medium | Strong outcome KPIs defined in tools/surge/reconcile.py:93-108 (lostCritical, criticalRecallP1P2, timeToTriageS), but computed offline per t |
| OPS03 | Adopt change flow processes with quality gates | Partially Implemented | High | No automated tests (infra/package.json:7, services/notifier/package.json:7 "no test specified"). Surge Lab golden set (corpus.py:3, reconcil |
| OPS04 | Mitigate deployment risks | Partially Implemented | High | No automated tests and 0 alarms, so nothing can trigger rollback; CloudFormation reverts only failed resource updates, not a bad intake or t |
| OPS05 | Establish workload supportability for production | Partially Implemented | High | No incident playbooks, although the surge failure mode is known: 3,555 Lambda throttles and 358 Bedrock throttles at concurrency limit 10 (c |
| OPS06 | Create an effective event response | Partially Implemented | Critical | Live: 0 CloudWatch alarms account-wide. Surge produced 2,644 API 5XX and 3,555 Lambda throttles, losing 181 of 288 critical reports, with no |
| OPS07 | Learn and evolve from events | Partially Implemented | Low | Strength: improvement loop built in, with before/after stages (deploy.ps1:6) measured by a seeded, deterministic surge (scenario.py:1; repla |
| SEC01 | Securely operate your workload | Partially Implemented | Medium | Account and Region pinned (infra/bin/firstsignal.ts:23) and asserted (scripts/assert-naomi.ps1:4-11), but before/after stages share one acco |
| SEC02 | Identity management | Partially Implemented | Medium | Principals are distinct: anonymous citizens, Cognito responders (stack:116-126), Lambda roles. Responder authentication is weak for the data |
| SEC03 | Permissions management | Partially Implemented | Medium | CDK grants are scoped per function (stack:151-179), but Bedrock, Rekognition, Polly, Transcribe and geo-places use resources '*' (stack:154- |
| SEC04 | Detection | Partially Implemented | High | Only default Lambda logs (plain print, never expire). 0 CloudTrail trails; no API Gateway, CloudFront or S3 access logs; Bedrock model invoc |
| SEC05 | Protecting networks | Partially Implemented | High | 0 WAF web ACLs; no stage throttling on unauthenticated POST /reports and /uploads (stack:236,241). A surge of ~14 citizens/s lost 64% of rep |
| SEC06 | Protecting compute | Partially Implemented | Medium | No Inspector Lambda scanning, no dependency audit or Dependabot (no .github); caret version ranges (services/notifier/package.json:14, infra |
| SEC07 | Data classification | Partially Implemented | Medium | No classification scheme for stored GPS coordinates, medical free text, contact details, photos and voice (intake.py:80-94); no data classif |
| SEC08 | Protecting data at rest | Partially Implemented | Medium | No automated data-at-rest protection: 0 Config recorders, PITR disabled, deletion protection off, versioning off, autoDeleteObjects (stack:6 |
| SEC09 | Protecting data in transit | Partially Implemented | Medium | Responder routes use the Cognito authorizer (stack:232-243); AWS calls are SigV4; pushes are VAPID-signed. Citizen POST /reports and /upload |
| SEC10 | Incident response | Not Implemented | Medium | No incident management plan in the repository (only README.md and scenario/ATTRIBUTION.md docs); no CloudTrail trail to support investigatio |
| SEC11 | Application security | Partially Implemented | Medium | Inputs allowlisted (lat/lon, contentType, status, team) and LLM output enum-normalised (triage.py:90-109). Gaps: no prompt-injection guardra |
| REL01 | Manage service quotas and constraints | Partially Implemented | Critical | Synchronous intake (services/py/intake.py:45-97) bound by 10 Lambda concurrency and Bedrock RPM; surge: 3,555 Lambda and 358 Bedrock throttl |
| REL02 | Plan your network topology | Partially Implemented | Medium | CloudFront (infra/lib/firstsignal-stack.ts:252-259) and regional API Gateway (218-226) are managed HA endpoints with Shield Standard; 0 WAF  |
| REL03 | Design your workload service architecture | Partially Implemented | Medium | Functions split per route (firstsignal-stack.ts:141-205), but Intake bundles transcription, translation, vision, triage, persistence, routin |
| REL04 | Design interactions in a distributed system to prevent failures | Partially Implemented | Critical | EventBridge decouples notifier (firstsignal-stack.ts:207-215), but intake.py:45-97 runs all AI calls synchronously before PutItem; any failu |
| REL05 | Design interactions in a distributed system to mitigate or withstand failures | Partially Implemented | Critical | Fallbacks exist for geocode (intake.py:144) and reply translation (language.py:76), but Bedrock/Rekognition errors become HTTP 500 before Pu |
| REL06 | Monitor workload resources | Partially Implemented | High | Only default AWS metrics; no API Gateway access logs, X-Ray, custom metrics or Bedrock invocation logging; plain print/console.error (index. |
| REL07 | Design your workload to adapt to changes in demand | Partially Implemented | High | Serverless auto-scales (Lambda; DynamoDB on-demand firstsignal-stack.ts:41,48; API Gateway) but effective ceiling is 10 concurrent execution |
| REL08 | Implement change | Partially Implemented | High | No test files; scripts/deploy.ps1:15-26 builds and deploys straight to the only stage with --require-approval never; no functional tests gat |
| REL09 | Back up data | Not Implemented | High | Reports table PITR disabled, deletion protection off, RemovalPolicy.DESTROY (firstsignal-stack.ts:42); Media bucket unversioned with autoDel |
| REL10 | Use fault isolation to protect your workload | Partially Implemented | High | Regional managed services are multi-AZ and Bedrock uses a cross-Region inference profile (firstsignal-stack.ts:148), but the life-safety wor |
| REL11 | Design your workload to withstand component failures | Partially Implemented | High | No alarms, health checks or synthetic canaries; the 64% surge loss was detected only by offline reconciliation (tools/surge/reconcile.py). |
| REL12 | Test reliability | Partially Implemented | Medium | No playbooks for investigating throttling, Bedrock errors, lost or unrouted reports; no playbook files in the repo. |
| REL13 | Plan for Disaster Recovery (DR) | Partially Implemented | High | No RTO or RPO defined; PITR disabled and no backups leave the effective RPO for life-safety reports unbounded. |
| PERF01 | Validate workload performance requirements | Partially Implemented | High | README.md:5 cites the Harvey 7× spike, but no documented throughput or latency target exists; deployed capacity (Lambda concurrency 10, Nova |
| PERF02 | Compute and hardware | Partially Implemented | Critical | Serverless services scale automatically, but Lambda account concurrency 10 and Bedrock RPM caused 3,555 Lambda and 358 Bedrock throttles; 77 |
| PERF03 | Data management | Partially Implemented | High | GET /reports full-Scans and filters `since` in memory (reports_api.py:24-34); client omits `since` (api.ts:147), polls every 4 s (Console.ts |
| PERF04 | Networking and content delivery | Partially Implemented | Medium | CloudFront serves the site, but photos upload at full resolution with no client resize (Report.tsx:121,201), bytes forwarded to Nova (intake |
| PERF05 | Monitor, test, and improve workload performance | Partially Implemented | Medium | Surge Lab CloudWatch snapshots located the bottlenecks (cw_snapshot.py:72-78), but production has no tracing, structured logs, custom metric |
| COST01 | Practice cloud financial management | Partially Implemented | Medium | Live: 0 AWS Budgets in the account; no cost forecast in README.md or repo, while public POST /reports (infra/lib/firstsignal-stack.ts:236) t |
| COST02 | Monitor cost and usage | Partially Implemented | Medium | Live: 0 Budgets and 0 CloudWatch alarms account-wide; no anomaly alerting evidenced while unauthenticated POST /reports and /uploads (stack: |
| COST03 | Manage the lifecycle of resources | Partially Implemented | Medium | Live: Lambda log groups never expire; Media bucket has no lifecycle rules; Reports table has no TTL (stack:39-43,52-62); no retention policy |
| COST04 | Plan for data transfer | Partially Implemented | Low | No VPC/NAT; single Region (infra/bin/firstsignal.ts:23); CloudFront fronts the SPA (stack:252-259); data-transfer cost components not docume |
| COST05 | Evaluate cost when selecting services | Partially Implemented | Medium | Strengths: tiered Nova models, maxTokens caps (triage.py:76; sitrep.py:44). Gaps: 4 s full-Scan polling (reports_api.py:28-33), unused moder |
| COST06 | Select the correct resource type, size, and number | Partially Implemented | Low | Surge Lab models load (1,200 citizens/120 s, README.md:59-65) but no cost model exists for idle months or Harvey-scale 56k reports/day (READ |
| COST07 | Select the best pricing model | Implemented |  | On-demand pricing everywhere (DynamoDB PAY_PER_REQUEST stack:41,48; Bedrock on-demand) fits near-zero baseline with disaster spikes; commitm |
| COST08 | Manage demand and supply resources | Partially Implemented | Medium | Synchronous intake, no queue; live: no stage throttling or WAF on public POST /reports and /uploads (stack:236,241); only cap is account con |
| COST09 | Optimize over time | Not Implemented | Low | No optimization history: uniform 1024 MB Lambdas (stack:133) and full-table Scans per poll/sitrep (reports_api.py:28-33; sitrep.py:24-29) un |
| COST10 | Automate operations | Partially Implemented | Low | CDK IaC and scripts/deploy.ps1 automate build/deploy; custom resources load geofences (stack:74-88); no CI/CD or scheduled cost-hygiene auto |
| SUS01 | Measure and monitor sustainability | Not Implemented | Medium | No custom metrics, dashboards or budgets (discovery). Triage token usage is computed (services/py/triage.py:85-86) but discarded; only model |
| SUS02 | Optimize resource provisioning | Partially Implemented | Low | Stages are IaC (scripts/deploy.ps1:6,25) with DESTROY/autoDeleteObjects (firstsignal-stack.ts:42,60-61); no ephemeral test stacks or automat |
| SUS03 | Enhance workload efficiency | Partially Implemented | High | Intake fully synchronous, no queue (intake.py:27-134); PutItem only after AI calls (97), so failures discard work. Surge: 3,555 Lambda and 3 |
| SUS04 | Optimize data and processing | Partially Implemented | Medium | Lambda log groups never expire; Media bucket has no lifecycle (firstsignal-stack.ts:52-62); Reports table no TTL (39-43); reply MP3s and tra |
| FND01 | Multi-account environment | Partially Implemented | Medium | Single standalone account with no AWS Organizations evidence; stack pinned to that one account (infra/bin/firstsignal.ts:23). |
| FND02 | Identity and access management | Partially Implemented | High | Deployer is an IAM user with long-lived access keys and AdministratorAccess (profile homesafe, scripts/deploy.ps1:25; README.md:51); static  |
| FND03 | Central observability management | Not Implemented | Medium | 0 CloudWatch alarms account-wide; SNS P1Alerts has 0 confirmed subscriptions; only EventBridge rule is GeofenceEnter (firstsignal-stack.ts:2 |
| FND04 | Resource and inventory management | Partially Implemented | High | Lambda account concurrency limit is 10 (live); surge run hit 3,555 Lambda and 358 Bedrock throttles; no quota monitoring or increase request |
| FND05 | Security and compliance | Partially Implemented | Medium | No cdk-nag or cfn-guard in infra/package.json:13-22; guardrails/ directory empty; no CI. Detectable misconfigurations shipped (PITR off, MFA |
| FND06 | Cloud financial management | Partially Implemented | Medium | 0 AWS Budgets (live); unauthenticated POST /reports (firstsignal-stack.ts:236) triggers several Bedrock calls per request, so abuse drives s |
| FND07 | Networking and connectivity | Not Implemented | Medium | 0 WAF web ACLs (REGIONAL and CLOUDFRONT); public unauthenticated POST /reports and /uploads (firstsignal-stack.ts:236,241); no Shield Advanc |

## Full BP Ledger (MANDATORY)

The 261 rows are concatenated verbatim from the seven pillar passes, sorted by pillar and then by BP ID. The row count was verified against the frozen manifest: 261 out of 261.

| BP ID | Pillar | Status | Risk Level | Evidence | Recommendation |
|-------|--------|--------|----------|----------|-----------------|
| OPS01-BP01 | Operational Excellence | Not Implemented | High | Python handlers emit no logs or metrics; the only app log line is services/notifier/index.mjs:62. Token usage computed at triage.py:85-86 is discarded. | Add Powertools Logger/Metrics: structured JSON logs keyed by reportId, EMF metrics for accepted/stored/failed reports, priority, and triage latency. |
| OPS01-BP02 | Operational Excellence | Partially Implemented | Medium | Surge Lab measures citizen outcomes (surge.py:75-76; results.json timeToVisibleS, meanAttemptsPerCitizen) only in tests; client failures (Report.tsx:136-138) are never reported; no RUM or canary. | Add CloudWatch RUM to the PWA and a Synthetics canary submitting a synthetic report end to end every 5 minutes. |
| OPS01-BP03 | Operational Excellence | Partially Implemented | Medium | AWS-vended Bedrock/Lambda metrics exist (cw_snapshot.py:26-47), but dependency failures are swallowed silently (intake.py:144-145; language.py:24-28, 76-77); Bedrock invocation logging disabled. | Emit per-dependency latency, error and throttle metrics (Bedrock, Location, Polly, Web Push); log every fallback; enable Bedrock invocation logging with PII controls. |
| OPS01-BP04 | Operational Excellence | Not Implemented | Medium | Lambda common props have no tracing (infra/lib/firstsignal-stack.ts:129-139); API stage untraced (220); async EventBridge hop to notifier (207-215) correlatable only via reportId. | Enable X-Ray/ADOT active tracing on API Gateway and all Lambdas; record reportId as a trace annotation across the EventBridge hop. |
| OPS02-BP01 | Operational Excellence | Partially Implemented | Medium | Strong outcome KPIs defined in tools/surge/reconcile.py:93-108 (lostCritical, criticalRecallP1P2, timeToTriageS), but computed offline per test run only, with no targets. | Set targets (for example 0 critical reports lost, P1 time-to-alert p95 under 30 s) and publish these KPIs continuously as CloudWatch metrics. |
| OPS02-BP02 | Operational Excellence | Not Implemented | Medium | Live: 0 CloudWatch dashboards. Only ad hoc post-test widget PNGs via GetMetricWidgetImage (tools/surge/cw_snapshot.py:26-61). | Define a CDK CloudWatch dashboard reusing the cw_snapshot widgets plus KPI metrics (intake success, critical lost, Bedrock throttles, concurrency). |
| OPS02-BP03 | Operational Excellence | Partially Implemented | Medium | Metrics analyzed only per surge run (tools/surge/cw_snapshot.py:70-81 to numbers.json); no review cadence or anomaly detection evident. | Schedule weekly metric reviews against KPI targets; add CloudWatch anomaly detection on intake errors and Bedrock throttles. |
| OPS02-BP04 | Operational Excellence | Not Implemented | Medium | No print/logging calls anywhere in services/py; live: Lambda log groups never expire; no metric filters or saved Logs Insights queries. | Adopt structured JSON logging, set 30-90 day retention, and save Logs Insights queries for failed intakes by reportId and error type. |
| OPS02-BP05 | Operational Excellence | Not Implemented | Low | No traces exist to analyze: no X-Ray on Lambda or API Gateway (infra/lib/firstsignal-stack.ts:129-139, 220). | After OPS01-BP04, review the X-Ray service map and intake trace latency routinely and after every surge test. |
| OPS02-BP06 | Operational Excellence | Not Implemented | Low | No Application Signals/ADOT instrumentation in infra/lib/firstsignal-stack.ts; with 0 alarms and no app logs or traces, AI-assisted investigation has nothing to correlate. | Once telemetry exists, use CloudWatch investigations or Application Signals MCP to draft instrumentation and alarms; human-review all generated configuration. |
| OPS03-BP01 | Operational Excellence | Partially Implemented | Medium | Strength: CDK IaC plus scripted build/deploy with account guard (deploy.ps1:12-26; assert-naomi.ps1:4-10), but run from a workstation with --require-approval never (deploy.ps1:25). | Move deploy.ps1 steps into a CodePipeline or GitHub Actions pipeline with synth, cdk diff review, and approval for IAM/security changes. |
| OPS03-BP02 | Operational Excellence | Partially Implemented | High | No automated tests (infra/package.json:7, services/notifier/package.json:7 "no test specified"). Surge Lab golden set (corpus.py:3, reconcile.py:104) runs manually, never gating triage changes. | Add unit tests for handlers and normalize(), plus a pre-deploy triage golden-set gate (critical recall at least 98%) and smoke surge on every change. |
| OPS03-BP03 | Operational Excellence | Partially Implemented | Low | TypeScript strict with tsc in build (web/tsconfig.json:8; web/package.json:8); no linter, formatter or SAST config; unbounded poll loop (intake.py:172-178); single commit, no review trail. | Add ruff, eslint, cdk-nag and dependency scanning in pre-commit and CI; require pull-request peer review. |
| OPS03-BP04 | Operational Excellence | Not Implemented | Medium | No CI/CD (no .github, no CodePipeline); single local commit; every deploy runs manually from a developer machine via scripts/deploy.ps1. | Automate build, test and deploy on merge to main with staged promotion (staging then prod); stop manual CLI deploys. |
| OPS03-BP05 | Operational Excellence | Partially Implemented | Low | Strength: managed Lambda runtimes (firstsignal-stack.ts:131, 185) and committed lockfiles; but no Dependabot or scanning, unpinned runtime boto3, no AWS Health runtime-deprecation tracking. | Enable Dependabot and Lambda vulnerability scanning, pin boto3 in a layer, and subscribe to AWS Health runtime-deprecation events. |
| OPS04-BP01 | Operational Excellence | Not Implemented | Medium | Single stage, single account; Lambdas deployed all at once with no aliases or CodeDeploy (firstsignal-stack.ts:141-205); -Hotswap path bypasses CloudFormation (deploy.ps1:4, 24). | Add a staging stack and deploy Lambdas through aliases with CodeDeploy canary; prohibit hotswap outside development. |
| OPS04-BP02 | Operational Excellence | Not Implemented | High | No automated tests and 0 alarms, so nothing can trigger rollback; CloudFormation reverts only failed resource updates, not a bad intake or triage release. | Use CodeDeploy Lambda deployments with alarm-based automatic rollback (intake 5XX, critical-lost) after automated tests pass. |
| OPS04-BP03 | Operational Excellence | Partially Implemented | Medium | Model IDs pinned (firstsignal-stack.ts:148; language.py:15); lockfiles; pre-build probes (probe_services.py, smoke_bedrock.py:9-10). But runtime boto3 unpinned and no lower environment for staging updates. | Pin SDK versions; test model and library upgrades in a staging stack with the Surge Lab golden set; document rollback per critical dependency. |
| OPS05-BP01 | Operational Excellence | Partially Implemented | Medium | Deploy and Surge Lab procedures documented and scripted (README.md:49-65; deploy.ps1). No runbooks for quota increases, VAPID rotation, responder onboarding; firstsignal.ts:11 cites nonexistent scripts/README. | Write tested runbooks, as code where possible, for quota increases, key rotation, responder user management, and stack restore. |
| OPS05-BP02 | Operational Excellence | Not Implemented | High | No incident playbooks, although the surge failure mode is known: 3,555 Lambda throttles and 358 Bedrock throttles at concurrency limit 10 (cloudwatch/numbers.json). | Create playbooks for intake 5XX surge, Bedrock throttling, and push-delivery failure, linked from alarms; rehearse them in Surge Lab game days. |
| OPS05-BP03 | Operational Excellence | Not Implemented | Low | No documented support or escalation for AWS or Web Push vendors; account appears free-plan (scripts/probe_services.py:1; SubscriptionRequiredException for GuardDuty, Comprehend), implying Basic support. | Before production, move to a paid plan with Business Support+ and document how to open and escalate quota and Bedrock cases. |
| OPS05-BP04 | Operational Excellence | Partially Implemented | Medium | Readiness tested pre-launch via Surge Lab (evidence/before/surge/before-harvey-1/results.json) and this review; README.md:16 marks demo-only. No ORR checklist or periodic re-review. | Adopt an ORR checklist (alarms, runbooks, quotas, rollback, data protection) as a launch gate and re-run it every release. |
| OPS06-BP01 | Operational Excellence | Not Implemented | Critical | Live: 0 CloudWatch alarms account-wide. Surge produced 2,644 API 5XX and 3,555 Lambda throttles, losing 181 of 288 critical reports, with no alert raised. | Define CDK alarms to an on-call SNS topic: intake 5XX rate, Lambda throttles and concurrency, Bedrock throttles, notifier errors, critical-lost KPI. |
| OPS06-BP02 | Operational Excellence | Partially Implemented | Medium | App-level self-healing only: stale push subscriptions auto-deleted (index.mjs:59-60), Comprehend/Translate fallback to Nova (language.py:24-28). No alarm-driven automation; EventBridge target lacks retry policy and DLQ. | Wire alarms to automated actions (shed sitrep and console polling load, page on-call); add EventBridge retry policy and DLQ for the notifier. |
| OPS06-BP03 | Operational Excellence | Not Implemented | High | Live: P1Alerts SNS has 0 confirmed subscriptions; email subscribed only if alertEmail context is set (firstsignal-stack.ts:66), which deploy.ps1:25 never passes. No on-call defined. | Define on-call owner and escalation tiers; subscribe duty officer and on-call through SNS or Incident Manager in CDK; require alertEmail at synth. |
| OPS07-BP01 | Operational Excellence | Cannot Determine |  | No production incidents yet; surge failure analyzed quantitatively (before-harvey-1 results.json, cloudwatch/numbers.json), but no post-incident or COE process or template in repo. | Interview needed: confirm whether a post-incident (COE) process exists; if not, adopt a template covering timeline, root cause, KPI impact, and owned actions. |
| OPS07-BP02 | Operational Excellence | Partially Implemented | Low | Strength: improvement loop built in, with before/after stages (deploy.ps1:6) measured by a seeded, deterministic surge (scenario.py:1; replay.py:4). No tracked, prioritized improvement backlog. | Track review findings as a prioritized backlog with owners and KPI targets; rerun the same seeded surge to verify each improvement. |
| OPS07-BP03 | Operational Excellence | Partially Implemented | Low | README documents architecture, deploy and Surge Lab (README.md:18-65); no ADRs, runbooks or ops docs; stale scripts/README reference (infra/bin/firstsignal.ts:11); single-commit history. | Add an in-repo docs folder with ADRs, runbooks and an operations overview; update docs as part of each change. |
| SEC01-BP01 | Security | Partially Implemented | Medium | Account and Region pinned (infra/bin/firstsignal.ts:23) and asserted (scripts/assert-naomi.ps1:4-11), but before/after stages share one account (scripts/deploy.ps1:6); no Organizations or production account. | Move production into a dedicated account under AWS Organizations with SCPs; keep dev/test and surge testing in separate accounts. |
| SEC01-BP02 | Security | Not Implemented | Medium | No documented control objectives or compliance mapping for GPS and medical data; 0 AWS Config recorders; Security Hub unavailable (SubscriptionRequiredException). | Define control objectives for location and health data, map each to a technical control, and validate them with Config conformance packs. |
| SEC01-BP03 | Security | Cannot Determine |  | Team threat-intelligence practice is not observable in repo or account; GuardDuty and Security Hub are unavailable, so no AWS-sourced findings are consumed. | Subscribe to AWS Security Bulletins and npm/Python dependency advisories; assign an owner to review them on a fixed cadence. |
| SEC01-BP04 | Security | Implemented |  | Fully managed serverless stack: Lambda, DynamoDB, S3, API Gateway, Cognito, CloudFront, Bedrock (infra/lib/firstsignal-stack.ts:39-259); no EC2 or self-managed software. | — |
| SEC01-BP05 | Security | Partially Implemented | Medium | CDK codifies BPA, enforceSSL, OAC and Cognito authorizers (stack:53-54,232-243,254), but no automated baseline: 0 CloudTrail trails, 0 Config recorders, no cdk-nag. | Add cdk-nag (AwsSolutions pack) to synth and deploy an account security baseline (CloudTrail, Config, IAM Access Analyzer) as code. |
| SEC01-BP06 | Security | Not Implemented | Medium | No threat model in repo (review/ and guardrails/ directories are empty); unmodelled threats evident: unauthenticated intake, prompt injection, upload abuse, report flooding. | Run a STRIDE threat model (e.g., Threat Composer) covering intake abuse, LLM prompt injection and responder takeover; track mitigations in the backlog. |
| SEC01-BP07 | Security | Not Implemented | Low | Available features unadopted: 0 Bedrock guardrails, Cognito ESSENTIALS tier (no threat protection), Bedrock invocation logging disabled; no evaluation cadence evidenced. | Review new security features quarterly; evaluate Bedrock Guardrails, Cognito threat protection and Inspector Lambda scanning first. |
| SEC02-BP01 | Security | Partially Implemented | Medium | Principals are distinct: anonymous citizens, Cognito responders (stack:116-126), Lambda roles. Responder authentication is weak for the data exposed: MFA OFF, password-only USER_PASSWORD_AUTH (stack:123). | Require MFA (TOTP or passkeys) for responders, move to SRP or managed login with PKCE, and document the principal inventory and lifecycle. |
| SEC02-BP02 | Security | Partially Implemented | Medium | Lambdas use role STS credentials; Cognito tokens and presigned URLs expire. Location API key has noExpiry:true (stack:93); deployer uses CLI v1 profile (assert-naomi.ps1:3), likely long-term keys. | Give the map key an expiry and rotate it; deploy with IAM Identity Center short-term credentials instead of long-term access keys. |
| SEC02-BP03 | Security | Partially Implemented | Medium | VAPID private key is a plaintext Lambda env var (stack:199), so also a literal in the CloudFormation template. Source infra/.vapid.json is git-ignored (infra/.gitignore:4). | Store the VAPID private key in Secrets Manager (KMS-encrypted), grant WristNotifier read access, fetch it at cold start, and rotate the exposed key. |
| SEC02-BP04 | Security | Partially Implemented | Low | Responders use one Cognito user pool with self sign-up disabled (stack:116-118); services use IAM roles. No federation to an agency IdP; deployer access likely not via IAM Identity Center. | Federate the user pool with responder agencies' IdP (SAML or OIDC) and use IAM Identity Center for human AWS access. |
| SEC02-BP05 | Security | Not Implemented | Medium | No rotation for any credential: Location map key never expires (stack:93), static VAPID keypair (infra/bin/firstsignal.ts:12-15), no credential audit (no IAM Access Analyzer or credential reports). | Automate rotation: map key expiry with scheduled re-issue, VAPID rotation via Secrets Manager, and periodic IAM credential reports for deployer keys. |
| SEC03-BP01 | Security | Partially Implemented | Medium | CDK grants are scoped per function (stack:151-179), but Bedrock, Rekognition, Polly, Transcribe and geo-places use resources '*' (stack:154-161,173); Intake has full Media read/write. | Scope bedrock:InvokeModel to the specific Nova inference-profile and model ARNs; restrict Intake S3 access to the uploads/, replies/ and transcripts/ prefixes. |
| SEC03-BP02 | Security | Partially Implemented | Low | Authorization is centralized in the API Gateway Cognito authorizer (stack:232-243) but coarse: the custom team attribute (stack:119) is never evaluated; any responder reads and PATCHes every report (reports_api.py:24-65). | Define an authorization model (team, role) and enforce it via Cognito groups or Amazon Verified Permissions, separating viewer and dispatcher rights. |
| SEC03-BP03 | Security | Partially Implemented | Low | Both buckets BLOCK_ALL with OAC (stack:53,247,254). Intentionally public: POST /reports and /uploads (stack:236,241), map key in public config.json (stack:274). No IAM Access Analyzer evidenced. | Enable IAM Access Analyzer (external and unused access); document the intentional public endpoints and re-review them every release. |
| SEC03-BP04 | Security | Not Applicable |  | Single account with no AWS Organizations and no cross-account resource sharing (RAM, cross-account roles or bucket policies) in the stack. | — |
| SEC03-BP05 | Security | Not Applicable |  | No third-party AWS account access or cross-account roles; external sharing is limited to time-bound presigned URLs (common.py:68-71) and encrypted Web Push payloads. | — |
| SEC04-BP01 | Security | Partially Implemented | High | Only default Lambda logs (plain print, never expire). 0 CloudTrail trails; no API Gateway, CloudFront or S3 access logs; Bedrock model invocation logging disabled. | Create a multi-Region CloudTrail trail with S3 data events for Media, enable API Gateway and CloudFront access logs, and set log retention. |
| SEC04-BP02 | Security | Not Implemented | Medium | 0 CloudWatch alarms and 0 dashboards account-wide; GuardDuty and Security Hub unavailable (SubscriptionRequiredException); no metrics for failed sign-ins or request spikes. | Alarm on API request-rate spikes, 4XX/5XX, Lambda throttles and Cognito sign-in failures; route alarms to a confirmed on-call SNS subscription. |
| SEC05-BP01 | Security | Implemented |  | Public tier is managed endpoints only: CloudFront with OAC to private S3 (stack:252-259) and API Gateway; Lambdas run in the AWS-managed VPC; data stores reachable only via IAM. | — |
| SEC05-BP02 | Security | Not Applicable |  | No customer VPC, subnets or security groups; component-to-component paths are IAM-authorized AWS API calls and CDK-scoped Lambda invoke permissions (stack:207-243). | — |
| SEC05-BP03 | Security | Not Implemented | High | 0 WAF web ACLs; no stage throttling on unauthenticated POST /reports and /uploads (stack:236,241). A surge of ~14 citizens/s lost 64% of reports, so a flood trivially denies intake. | Attach AWS WAF (rate-based rules, Bot Control, IP reputation) to API Gateway and CloudFront; set per-method throttling on the public routes. |
| SEC05-BP04 | Security | Not Implemented | Medium | No automated network protection: no WAF managed rule groups, no Firewall Manager, no Shield Advanced (Shield Standard only); no protections codified in the CDK stack. | Define WAF web ACLs with AWS Managed Rules in CDK so protection deploys with the stack; automate IP-set updates from threat feeds. |
| SEC06-BP01 | Security | Not Implemented | Medium | No Inspector Lambda scanning, no dependency audit or Dependabot (no .github); caret version ranges (services/notifier/package.json:14, infra/package.json). | Enable Amazon Inspector Lambda code and dependency scanning; add npm audit and pip-audit to the deploy path and review dependency upgrades. |
| SEC06-BP02 | Security | Implemented |  | Compute uses AWS-managed, AWS-patched Lambda runtimes python3.13 and nodejs22.x (stack:131,185); no custom images or AMIs. | — |
| SEC06-BP03 | Security | Implemented |  | Lambda-only compute with no SSH, instances or interactive shells; all infrastructure is defined in CDK (infra/lib/firstsignal-stack.ts). | — |
| SEC06-BP04 | Security | Partially Implemented | Low | Lockfiles with integrity hashes are installed via npm ci (README.md:54; stack:184), but there is no Lambda code-signing config or artifact signing (stack:141-205). | Configure AWS Signer with a Lambda CodeSigningConfig and build signed artifacts in an automated pipeline. |
| SEC06-BP05 | Security | Partially Implemented | Low | AWS patches managed Lambda runtimes automatically, but nothing else is automated: GuardDuty Lambda Protection unavailable, no Inspector, no automated dependency updates. | Enable Inspector and GuardDuty Lambda Protection once the account subscription allows; automate dependency-update pull requests. |
| SEC07-BP01 | Security | Not Implemented | Medium | No classification scheme for stored GPS coordinates, medical free text, contact details, photos and voice (intake.py:80-94); no data classification document exists. | Classify report fields (e.g., GPS, medical and contact as Restricted) and tag the Reports table and Media bucket so classification drives controls. |
| SEC07-BP02 | Security | Partially Implemented | Medium | Baseline controls exist (BPA, TLS, Cognito-gated reads) but none tied to sensitivity: every responder sees all reports (reports_api.py:24-51), 3600 s presigned media (common.py:68), plaintext contact (intake.py:93). | Tie controls to classification: restrict detail and media access by team or role, shorten presigned lifetimes, and mask contact data where not needed. |
| SEC07-BP03 | Security | Not Implemented | Low | No automated sensitive-data discovery: no Macie on the Media bucket (photos, voice, transcripts/), no PII detection on report text; Comprehend unavailable in the account. | Enable Amazon Macie on the Media bucket and use Bedrock Guardrails sensitive-information filters to flag reports containing personal data. |
| SEC07-BP04 | Security | Not Implemented | Medium | No retention rules: no DynamoDB TTL, no S3 lifecycle on photos, voice, transcripts and replies, Lambda logs never expire; RemovalPolicy.DESTROY on tables (stack:42,49) with no backups. | Define retention per class: DynamoDB TTL on reports, S3 lifecycle expiry per prefix, log retention, and isolated AWS Backup copies with Vault Lock. |
| SEC08-BP01 | Security | Partially Implemented | Low | No key material handled by the workload, but no customer-managed KMS keys: DynamoDB uses an AWS-owned key, Media SSE-S3, SNS and log groups without KMS. | Use customer-managed KMS keys for Reports, Media and the P1 topic, with key policies limited to workload roles and CloudTrail-audited usage. |
| SEC08-BP02 | Security | Partially Implemented | Low | DynamoDB, S3 (SSE-S3) and Lambda env are encrypted by service defaults; the P1Alerts topic (stack:65), carrying location and summary (intake.py:107-111), has no server-side encryption. | Enable SSE-KMS on the P1Alerts topic and add a Config rule or cdk-nag check that enforces encryption at rest. |
| SEC08-BP03 | Security | Not Implemented | Medium | No automated data-at-rest protection: 0 Config recorders, PITR disabled, deletion protection off, versioning off, autoDeleteObjects (stack:61), 0 AWS Backup plans. | Enable PITR and deletion protection on Reports, versioning on Media, RETAIN removal policies, AWS Backup plans, and Config rules for encryption drift. |
| SEC08-BP04 | Security | Partially Implemented | Medium | Table access only via CDK-scoped IAM grants; buckets private. But client-supplied photoKey/audioKey reference any Media object (intake.py:38-39,54-59), no per-team scoping, 1-hour presigned GETs. | Validate photoKey and audioKey against the uploads/ prefix server-side, scope responder reads by team, and cut presigned GET expiry to minutes. |
| SEC09-BP01 | Security | Implemented |  | TLS certificates are AWS-managed and auto-renewed (default *.cloudfront.net and execute-api endpoints); no private keys or custom certificates are handled. | — |
| SEC09-BP02 | Security | Partially Implemented | Low | enforceSSL on both buckets (stack:54,248), REDIRECT_TO_HTTPS (stack:255), HTTPS-only API. Gaps: CloudFront minimum protocol TLSv1 (default certificate), no HSTS (no response headers policy). | Use a custom domain with an ACM certificate and the TLSv1.2_2021 policy; add a CloudFront response headers policy with HSTS. |
| SEC09-BP03 | Security | Partially Implemented | Medium | Responder routes use the Cognito authorizer (stack:232-243); AWS calls are SigV4; pushes are VAPID-signed. Citizen POST /reports and /uploads accept any unauthenticated caller (stack:236,241). | Issue short-lived anonymous intake credentials (e.g., Cognito identity pool guest access) and add WAF CAPTCHA or challenge on the public routes. |
| SEC10-BP01 | Security | Cannot Determine |  | No incident contacts or roles documented in repo; the account security alternate contact is not in evidence; P1Alerts SNS topic has 0 confirmed subscriptions. | Set the account security alternate contact, name an incident owner and escalation path, and record AWS Support and legal contacts. |
| SEC10-BP02 | Security | Not Implemented | Medium | No incident management plan in the repository (only README.md and scenario/ATTRIBUTION.md docs); no CloudTrail trail to support investigations. | Write an incident response plan covering data exposure, intake abuse and responder compromise, with roles, communications and evidence preservation. |
| SEC10-BP03 | Security | Not Implemented | Medium | No security playbooks for likely events: leaked VAPID key, report flooding, compromised responder account, abused map key. | Write playbooks for those scenarios (revoke Cognito tokens, rotate VAPID and map keys, apply WAF blocks) and keep them with the repo. |
| SEC10-BP04 | Security | Not Implemented | Low | Surge Lab (tools/surge/) tests load only; no security incident simulations or game days are evidenced. | Run a tabletop exercise per playbook, then a game day (e.g., a simulated report flood or credential leak) before production use. |
| SEC10-BP05 | Security | Not Implemented | Low | No post-incident review framework or template; the before/after surge evidence shows a learning practice for reliability, not security. | Adopt a blameless post-incident review template that tracks root causes and security actions to closure. |
| SEC11-BP01 | Security | Cannot Determine |  | Security ownership and application-security training are organizational practices not observable in the repo or account. | Name a security owner for the workload and train developers on secure coding and the OWASP Top 10 for LLM applications. |
| SEC11-BP02 | Security | Partially Implemented | Medium | Inputs allowlisted (lat/lon, contentType, status, team) and LLM output enum-normalised (triage.py:90-109). Gaps: no prompt-injection guardrail, moderation labels ignored (intake.py:57), unbounded upload size (uploads.py:22-23). | Add a Bedrock Guardrail with prompt-attack filters, act on moderation labels, use presigned POST with content-length-range, and validate object-key prefixes. |
| SEC11-BP03 | Security | Not Implemented | Medium | No automated tests or security scans: test scripts are placeholders (infra/package.json:7, services/notifier/package.json:7), no test files, no CI/CD pipeline. | Add unit tests, SAST (e.g., Semgrep or Bandit), dependency scanning and cdk-nag, and run them automatically before every deploy. |
| SEC11-BP04 | Security | Not Implemented | Low | No penetration test is evidenced for the public intake API, upload flow or responder console. | Before handling real reports, run an authorised penetration test of the API, uploads, Cognito sign-in and LLM prompt-injection paths. |
| SEC11-BP05 | Security | Cannot Determine |  | Single commit in git history (82539e7); no pull-request workflow, branch protection or .github directory, so review practice cannot be verified. | Require peer review through pull requests with branch protection, with security-focused review of IAM and CDK changes. |
| SEC11-BP06 | Security | Not Implemented | Low | Dependencies are pulled straight from the public npm registry (npm ci, README.md:54); no CodeArtifact or curated mirror. | Proxy npm and PyPI through AWS CodeArtifact with an upstream allow-list, and pin approved versions. |
| SEC11-BP07 | Security | Partially Implemented | Medium | Deployed programmatically with CDK, but by hand from a laptop with --require-approval never and optional --hotswap-fallback (scripts/deploy.ps1:24-25); no pipeline or staging. | Move deploys to a CI/CD pipeline with least-privilege roles, security approval of cdk diff, and a staging stage; drop hotswap for shared stages. |
| SEC11-BP08 | Security | Not Applicable |  | No CI/CD pipeline exists (no .github, no CodePipeline); deployment-path security is assessed under SEC11-BP07. | — |
| REL01-BP01 | Reliability | Partially Implemented | High | Limits learned empirically: tools/surge/cw_snapshot.py:28 notes "account limit = 10 concurrent"; Bedrock 200/200/25 RPM known, but no documented quota inventory or demand sizing. | Document quotas per dependency (Lambda concurrency, Bedrock RPM, API Gateway, Location, Polly) against Harvey-scale demand; request Lambda concurrency increase to the 1,000 default or higher. |
| REL01-BP02 | Reliability | Not Implemented | Medium | Single account and Region pinned (infra/bin/firstsignal.ts:23); no per-account/Region quota tracking; any new prod, staging or DR account/Region would start with low defaults. | Track quotas per account and Region with Service Quotas; replicate Lambda and Bedrock increases to every future prod, staging or DR account/Region before use. |
| REL01-BP03 | Reliability | Not Implemented | Critical | Synchronous intake (services/py/intake.py:45-97) bound by 10 Lambda concurrency and Bedrock RPM; surge: 3,555 Lambda and 358 Bedrock throttles, 772/1,200 reports (181/288 critical) lost. | Accept and persist first, buffer in SQS (API Gateway direct integration), drain triage with concurrency sized below Bedrock RPM; return 202 with reportId. |
| REL01-BP04 | Reliability | Not Implemented | High | 0 CloudWatch alarms account-wide; no Service Quotas usage alarms; surge hit max concurrency 10 = account limit (evidence/before/surge/before-harvey-1/cloudwatch/numbers.json), seen only offline. | Alarm on Service Quotas usage metrics (Lambda ConcurrentExecutions, Bedrock throttles/RPM) at 70-80% of quota, notifying a confirmed on-call SNS subscription. |
| REL01-BP05 | Reliability | Not Implemented | Medium | No quota automation: no Quota Monitor, no Service Quotas request templates; quotas absent from CDK app and scripts/deploy.ps1. | Deploy Quota Monitor for AWS or Service Quotas request templates to track utilization and automate increase requests; add a quota check to the deploy runbook. |
| REL01-BP06 | Reliability | Not Implemented | High | Zero headroom: lambdaMaxConcurrent 10 equals accountConcurrencyLimit 10 (cloudwatch/numbers.json); 358 Bedrock throttles; no failover capacity exists anywhere. | Size quotas so Harvey-scale peak uses under 50%: raise Lambda concurrency and Bedrock RPM (or provisioned throughput); mirror quotas in any failover Region. |
| REL02-BP01 | Reliability | Partially Implemented | Medium | CloudFront (infra/lib/firstsignal-stack.ts:252-259) and regional API Gateway (218-226) are managed HA endpoints with Shield Standard; 0 WAF web ACLs on public POST /reports, /uploads. | Attach AWS WAF (rate-based plus managed rules) to CloudFront and API Gateway; consider a Route 53 custom domain with health checks to enable failover. |
| REL02-BP02 | Reliability | Not Applicable |  | No VPC, private networks or on-premises connectivity; workload uses only serverless managed services (infra/lib/firstsignal-stack.ts). | — |
| REL03-BP01 | Reliability | Partially Implemented | Medium | Functions split per route (firstsignal-stack.ts:141-205), but Intake bundles transcription, translation, vision, triage, persistence, routing and reply in one synchronous handler (intake.py:27-134). | Segment intake into accept/persist and asynchronous triage, routing and reply stages (SQS or Step Functions) with independent scaling and failure isolation. |
| REL03-BP02 | Reliability | Implemented |  | One Lambda per business capability: intake, reports API, uploads, sitrep, push subscribe, wrist notifier (firstsignal-stack.ts:141-205; services/py/*.py; services/notifier/index.mjs). | — |
| REL03-BP03 | Reliability | Partially Implemented | Medium | Contracts implicit: client TS interfaces (web/src/lib/api.ts:44-69), triage tool schema (triage.py:31-52); no OpenAPI, API Gateway models or request validators; validation ad hoc in handlers. | Publish an OpenAPI spec with JSON Schema models and API Gateway request validators for POST /reports and /uploads; version the API. |
| REL04-BP01 | Reliability | Partially Implemented | Medium | Dependencies listed (README.md:18-34), geocode treated as soft (intake.py:144), but intake designed as hard real-time request/reply; no hard/soft dependency classification. | Classify intake as accept-then-process; document each dependency (Bedrock, Rekognition, Location, Polly, Transcribe) as hard or soft with its failure behavior. |
| REL04-BP02 | Reliability | Partially Implemented | Critical | EventBridge decouples notifier (firstsignal-stack.ts:207-215), but intake.py:45-97 runs all AI calls synchronously before PutItem; any failure loses the report (63% of critical lost in surge). | Persist the raw report first, enqueue to SQS with DLQ, process triage, routing and reply asynchronously; let citizens check status by reportId. |
| REL04-BP03 | Reliability | Not Implemented | Medium | Console polls every 4 s (web/src/pages/Console.tsx:18,117) a full-table Scan (reports_api.py:28-33); cost grows with report count and consumes shared concurrency during surges. | Serve a fixed-size periodically materialized snapshot (S3/CloudFront) or since-cursor queries on a GSI instead of full scans per poll. |
| REL04-BP04 | Reliability | Partially Implemented | High | Client reuses clientReportId on retries (web/src/pages/Report.tsx:44,131) but server ignores it: new reportId (intake.py:36), unconditional PutItem (97); 3 duplicates, 9 stored-but-reported-failed. | Use clientReportId as idempotency key: conditional PutItem (attribute_not_exists) keyed on it; return the stored result for repeated requests. |
| REL05-BP01 | Reliability | Partially Implemented | Critical | Fallbacks exist for geocode (intake.py:144) and reply translation (language.py:76), but Bedrock/Rekognition errors become HTTP 500 before PutItem (intake.py:97); 358 Bedrock throttles lost reports. | On AI failure store report as UNTRIAGED with rule-based priority (lifeThreat→P1), alert responders, retry triage asynchronously; add a fallback triage model. |
| REL05-BP02 | Reliability | Not Implemented | High | No stage/method throttling (account default 10,000 rps), usage plans, WAF or reserved concurrency; public unauthenticated POST /reports (firstsignal-stack.ts:236) can exhaust 10-slot concurrency and Bedrock quota. | Set API Gateway method throttling matched to backend capacity, WAF per-IP rate rules, reserved concurrency for Intake; return 429 with Retry-After. |
| REL05-BP03 | Reliability | Partially Implemented | High | boto3 clients rely on default legacy retries, no Config (intake.py:16-20, triage.py:7); web fetch has no retry policy (api.ts:135); re-taps amplified load to 2.54 attempts per citizen. | Configure botocore standard/adaptive retries capped within the latency budget; client exponential backoff with jitter honoring Retry-After, only on idempotent requests. |
| REL05-BP04 | Reliability | Partially Implemented | Medium | Early 400 validation (intake.py:31-34), but unbounded while-True Transcribe poll (172-178); up to 29 s server work outlives the 10 s client timeout, holding scarce concurrency. | Bound every wait to a request deadline, move Transcribe to async completion events, and shed load early (429) when concurrency or queue depth exceeds limits. |
| REL05-BP05 | Reliability | Partially Implemented | Medium | Lambda timeouts set (firstsignal-stack.ts:134 29 s; 187 20 s), but boto3 clients lack connect/read timeouts (60 s default read) and web fetch has no AbortController (api.ts:135). | Set botocore connect/read timeouts per dependency within the 29 s budget (e.g., Bedrock 10 s); add AbortController timeouts to web fetch calls. |
| REL05-BP06 | Reliability | Implemented |  | All compute is stateless Lambda; state persisted in DynamoDB and S3 (firstsignal-stack.ts:39-62); only per-container availability caches (intake.py:148, language.py:17). | — |
| REL05-BP07 | Reliability | Partially Implemented | High | Only model IDs overridable via env vars (triage.py:8, sitrep.py:11, language.py:15); no levers for store-only intake, skipping photo/Polly/translation, disabling sitrep, or load shedding. | Add AppConfig feature flags for store-only intake, skipping Rekognition/Polly/translation, disabling sitrep and switching triage model; document levers in a runbook. |
| REL06-BP01 | Reliability | Partially Implemented | High | Only default AWS metrics; no API Gateway access logs, X-Ray, custom metrics or Bedrock invocation logging; plain print/console.error (index.mjs:62); report loss detectable only offline. | Enable API access logs, Powertools structured logs and EMF metrics (ReportsAccepted, TriageFailed, P1Routed), X-Ray and Bedrock invocation logging; set log retention. |
| REL06-BP02 | Reliability | Not Implemented | Medium | 0 dashboards, no metric filters or EMF metrics; KPIs (lost, time-to-triage, P1 routed) computed only offline by tools/surge/reconcile.py:98-105. | Define operational KPIs (intake success rate, time-to-triage p95, P1 routed ratio) as CloudWatch metrics on a dashboard. |
| REL06-BP03 | Reliability | Not Implemented | High | 0 CloudWatch alarms account-wide; P1Alerts SNS topic (firstsignal-stack.ts:65-66) has 0 confirmed subscriptions; 2,644 API 5XX during surge raised no notification. | Alarm on API 5XX rate, Lambda throttles/errors, Bedrock throttles and intake success; route to a confirmed on-call SNS or ChatOps subscription. |
| REL06-BP04 | Reliability | Not Implemented | Medium | No alarms and no automated responses (no EventBridge or SSM Automation remediation) in the stack or account. | Wire alarms to automated actions (e.g., EventBridge-triggered Lambda or SSM Automation flipping a store-only flag) plus human escalation. |
| REL06-BP05 | Reliability | Not Implemented | Medium | Unstructured print/console.error only; no correlation IDs, API access logs or saved Logs Insights queries; all Lambda log groups never expire. | Adopt structured JSON logging with reportId correlation, enable API access logs, save Logs Insights failure queries, and set retention. |
| REL06-BP06 | Reliability | Not Implemented | Low | No monitoring review process or artifacts; nothing exists to review (0 alarms, 0 dashboards). | Review metrics, alarms and dashboards against SLOs after each game day, incident and quarter. |
| REL06-BP07 | Reliability | Not Implemented | Medium | No X-Ray on Lambda (common props firstsignal-stack.ts:130-139) or API Gateway; no trace propagation across EventBridge to notifier; reportId is the only implicit correlation. | Enable X-Ray active tracing on API Gateway and all Lambdas (Powertools Tracer); annotate traces with reportId through EventBridge and notifier. |
| REL07-BP01 | Reliability | Partially Implemented | High | Serverless auto-scales (Lambda; DynamoDB on-demand firstsignal-stack.ts:41,48; API Gateway) but effective ceiling is 10 concurrent executions; surge peaked at 10 with 3,555 throttles. | Raise account concurrency, set reserved concurrency per function, and buffer intake via SQS so scaling is governed rather than hard-capped. |
| REL07-BP02 | Reliability | Implemented |  | Fully managed serverless (Lambda, DynamoDB, API Gateway, S3, CloudFront); AWS replaces impaired execution environments and capacity automatically; no self-managed servers. | — |
| REL07-BP03 | Reliability | Partially Implemented | High | Lambda scales on demand but no headroom (limit 10); Bedrock RPM fixed (200/25); no provisioned concurrency or throughput for a 7× disaster spike. | Pre-arrange disaster capacity: quota increases, provisioned concurrency for Intake, Bedrock provisioned throughput or model fallback, scaled on queue depth. |
| REL07-BP04 | Reliability | Implemented |  | Surge Lab (tools/surge/surge.py) replays 1,200 citizens in 120 s with re-taps; reconcile.py verifies DynamoDB; results in evidence/before/surge/before-harvey-1. | — |
| REL08-BP01 | Reliability | Partially Implemented | Medium | Scripted deploy (scripts/deploy.ps1, scripts/assert-naomi.ps1) and README deploy steps; no rollback, incident or operational runbooks. | Write versioned runbooks for deploy, rollback, quota increase and surge response alongside the code. |
| REL08-BP02 | Reliability | Not Implemented | High | No test files; scripts/deploy.ps1:15-26 builds and deploys straight to the only stage with --require-approval never; no functional tests gate changes. | Add unit and API functional tests (POST /reports success and dependency-failure paths) run before deploy; block deployment on failure. |
| REL08-BP03 | Reliability | Not Implemented | Medium | Surge Lab runs manually, not in deployment; no resilience or fault tests gate changes; FIS returns SubscriptionRequiredException. | Run a short surge plus dependency-failure test (simulated Bedrock throttling) in a pre-prod stage as a deployment gate. |
| REL08-BP04 | Reliability | Partially Implemented | Medium | CDK deploys new Lambda assets, but functions update $LATEST in place (no versions, aliases or canary); deploy.ps1:24 offers --hotswap-fallback bypassing CloudFormation. | Publish Lambda versions with aliases and CodeDeploy canary/linear shifting with alarm rollback; restrict hotswap to dev stages. |
| REL08-BP05 | Reliability | Partially Implemented | Medium | deploy.ps1 automates build and cdk deploy but runs manually from a workstation; no CI/CD pipeline, staging environment or approval stages. | Create a pipeline (CodePipeline or GitHub Actions with OIDC) promoting through staging to prod with tests and alarm-based rollback. |
| REL09-BP01 | Reliability | Not Implemented | High | Reports table PITR disabled, deletion protection off, RemovalPolicy.DESTROY (firstsignal-stack.ts:42); Media bucket unversioned with autoDeleteObjects (60-61); 0 AWS Backup plans. | Enable PITR and deletion protection on Reports, RETAIN removal policies, S3 versioning on Media; include both in an AWS Backup plan. |
| REL09-BP02 | Reliability | Not Implemented | Medium | No backups exist to secure (0 Backup plans, PITR off); tables use AWS-owned default SSE; no backup vault or customer-managed KMS key. | Use an AWS Backup vault encrypted with a customer-managed KMS key and a restrictive vault access policy. |
| REL09-BP03 | Reliability | Not Implemented | High | No automated backups: 0 AWS Backup plans, PITR disabled on Reports and PushSubscriptions, S3 versioning never enabled. | Define in CDK an AWS Backup plan (continuous PITR plus daily) for both DynamoDB tables and the Media bucket. |
| REL09-BP04 | Reliability | Not Implemented | Medium | No restore tests or recovery procedures; no backups exist to restore. | Schedule AWS Backup restore testing and validate restored report data against expected item counts. |
| REL09-BP05 | Reliability | Not Implemented | Medium | Single account; no logically air-gapped vault, Vault Lock or cross-account backup copy; DESTROY policies let stack deletion erase all data. | Copy backups to a logically air-gapped vault or separate account protected with Vault Lock (compliance mode). |
| REL10-BP01 | Reliability | Partially Implemented | High | Regional managed services are multi-AZ and Bedrock uses a cross-Region inference profile (firstsignal-stack.ts:148), but the life-safety workload is single-Region (firstsignal.ts:23). | Define resilience targets; plan multi-Region active/passive intake (DynamoDB global tables, S3 replication, Route 53 failover) when SLOs require it. |
| REL10-BP02 | Reliability | Not Applicable |  | No single-AZ components: Lambda, DynamoDB, S3, API Gateway, Cognito, Location and SNS are regional multi-AZ services by default. | — |
| REL10-BP03 | Reliability | Not Implemented | High | No reserved concurrency (common props firstsignal-stack.ts:130-139); Intake, ReportsApi, Uploads, Sitrep and Notifier share the 10-slot pool; 3,555 throttles across all functions in surge. | Reserve concurrency for Intake and WristNotifier, cap ReportsApi and Sitrep; isolate stages with separate queues; consider cells per area. |
| REL11-BP01 | Reliability | Not Implemented | High | No alarms, health checks or synthetic canaries; the 64% surge loss was detected only by offline reconciliation (tools/surge/reconcile.py). | Add a CloudWatch Synthetics canary on POST /reports and alarms on intake success, throttles and 5XX, notifying a confirmed on-call. |
| REL11-BP02 | Reliability | Partially Implemented | Medium | AZ failover handled by managed services; Bedrock cross-Region profile (firstsignal-stack.ts:148); no fallback triage model, CloudFront origin failover or Region failover. | Fail over triage to a fallback model then rule-based priority on throttling; add CloudFront origin group; plan DR Region failover. |
| REL11-BP03 | Reliability | Partially Implemented | High | Managed services self-heal; EventBridge target has default retries, no DLQ (firstsignal-stack.ts:207-215); failed intakes never reprocessed; 13 of 65 stored P1 never routed (results.json). | Add DLQs/on-failure destinations for the notifier; a scheduled reconciler re-routes unassigned P1/P2 (default duty team) and retriages UNTRIAGED reports. |
| REL11-BP04 | Reliability | Partially Implemented | Medium | Request path uses data-plane APIs (PutItem, Converse, BatchEvaluateGeofences), but recovery needs control-plane actions (cdk deploy, Lambda config edits, quota requests); no pre-provisioned standby. | Pre-provision capacity and keep runtime levers in data-plane stores (AppConfig or DynamoDB flags) so recovery avoids CloudFormation and quota requests. |
| REL11-BP05 | Reliability | Partially Implemented | High | Static SPA/config on CloudFront; console keeps last data on sync errors (Console.tsx:111-113); but intake has no reserved/provisioned capacity and collapsed bimodally under surge (35.7% triaged). | Pre-provision intake capacity (reserved/provisioned concurrency, quota headroom) and a queue so surge behavior matches normal mode. |
| REL11-BP06 | Reliability | Not Implemented | High | 0 alarms, no AWS Health notifications, P1Alerts topic 0 confirmed subscriptions; citizens see only a generic error (Report.tsx:136-138); no status communication. | Subscribe on-call to availability alarms and AWS Health events via SNS/ChatOps; show citizens a degraded-mode banner with 911 fallback guidance. |
| REL11-BP07 | Reliability | Not Implemented | High | No availability target, SLO or SLA defined; architecture never sized to the Harvey-scale requirement and measured 64% report loss (results.json). | Define SLOs (e.g., 99.9% of reports durably accepted within 5 s at 10× baseline) and design and test against them. |
| REL12-BP01 | Reliability | Not Implemented | Medium | No playbooks for investigating throttling, Bedrock errors, lost or unrouted reports; no playbook files in the repo. | Write playbooks for intake 5XX, Lambda/Bedrock throttling and unrouted P1 reports, with the metrics and Logs Insights queries to check. |
| REL12-BP02 | Reliability | Partially Implemented | Low | Surge failure analysed via reconcile.py and CloudWatch snapshots (evidence/before/surge/before-harvey-1/cloudwatch); no formal post-incident (COE) process or action tracking. | Adopt a correction-of-error template (impact, timeline, five whys, actions, owners) for incidents and game days; track actions to closure. |
| REL12-BP03 | Reliability | Implemented |  | Harvey-scale test (1,200 citizens/120 s, ~14/s peak) measured latency, loss and triage recall (evidence/before/surge/before-harvey-1/results.json), plus seed-baseline and smoke-1 runs. | — |
| REL12-BP04 | Reliability | Not Implemented | Medium | No fault injection experiments; FIS returns SubscriptionRequiredException; Surge Lab exercises load only, not dependency failures. | Inject dependency faults (Bedrock throttling, Rekognition errors, Lambda throttling) via FIS or code-level fault flags in a non-prod stage. |
| REL12-BP05 | Reliability | Not Implemented | Medium | No game days involving responders or operators; one scripted surge run with no exercised response procedures. | Run periodic disaster-surge game days with responders and on-call, exercising levers, alarms and playbooks. |
| REL13-BP01 | Reliability | Not Implemented | High | No RTO or RPO defined; PITR disabled and no backups leave the effective RPO for life-safety reports unbounded. | Define RTO/RPO per component (e.g., intake RTO minutes, reports RPO seconds) and align backup and DR design to them. |
| REL13-BP02 | Reliability | Not Implemented | High | No DR strategy: single Region (firstsignal.ts:23), no backups or cross-Region replication, DESTROY removal policies (firstsignal-stack.ts:42,49,60). | Adopt a DR strategy matching objectives: backup-and-restore at minimum; pilot light with DynamoDB global tables and S3 replication for intake. |
| REL13-BP03 | Reliability | Not Implemented | Medium | No DR implementation exists to test; no restore or failover tests. | Once DR exists, test restore and failover regularly and record achieved RTO/RPO. |
| REL13-BP04 | Reliability | Not Implemented | Low | No DR site; 0 AWS Config recorders; --hotswap-fallback option (deploy.ps1:24) can drift Lambda code from the CloudFormation template. | Deploy any DR Region from the same CDK app; enable AWS Config and CloudFormation drift detection; avoid hotswap on deployed stages. |
| REL13-BP05 | Reliability | Partially Implemented | Medium | CDK can rebuild infrastructure (scripts/deploy.ps1), but environment is pinned to us-east-1 (firstsignal.ts:23), with no automated data restore or failover. | Parameterize the Region in CDK, automate restore from backups and DNS failover (Route 53 health checks or ARC), and rehearse it. |
| PERF01-BP01 | Performance Efficiency | Partially Implemented | High | README.md:5 cites the Harvey 7× spike, but no documented throughput or latency target exists; deployed capacity (Lambda concurrency 10, Nova 200 RPM) was never sized against it. | Agree targets with responders, such as accepting 100% of reports at Harvey-peak rate and a critical time-to-triage p95; size Lambda and Bedrock quotas to them. |
| PERF01-BP02 | Performance Efficiency | Partially Implemented | Medium | Some deliberate trade-offs (static vetted guidance, reply.py:10-11; small Nova models for routine steps), but no ADRs; full AI chain runs before persisting (intake.py:50-97). | Record ADRs weighing rich synchronous reply versus durability/throughput; prefer persist-first intake with asynchronous enrichment (translation, Polly, push). |
| PERF01-BP03 | Performance Efficiency | Partially Implemented | Medium | Surge Lab derives KPIs (lost reports, critical recall, time-to-triage p50/p95) in tools/surge/reconcile.py and results.json, but no targets and no production emission (no custom metrics). | Adopt these KPIs with explicit targets; emit triage latency, accepted/failed reports and priority from intake as CloudWatch EMF metrics. |
| PERF01-BP04 | Performance Efficiency | Not Implemented | High | Live: 0 CloudWatch alarms and 0 dashboards; no tolerance thresholds defined. Surge produced 3,555 Lambda throttles and 2,644 API 5XX with no alert (cloudwatch/numbers.json). | Define tolerances per KPI; alarm on Lambda Throttles, Bedrock InvocationThrottles, API 5XXError and p95 Latency, routed to a confirmed on-call channel; add an operational dashboard. |
| PERF02-BP01 | Performance Efficiency | Partially Implemented | Medium | Lambda plus managed AI services fit spiky, near-zero-idle load (firstsignal-stack.ts:129-205), but a 5-10 s multi-service chain runs synchronously, including a 1 s Transcribe polling loop (intake.py:172-178). | Keep Lambda; split intake into a fast accept function and SQS-driven or Step Functions triage workers; replace Transcribe polling with its EventBridge completion event. |
| PERF02-BP02 | Performance Efficiency | Partially Implemented | Low | Only default Lambda metrics, snapshotted ad hoc by tools/surge/cw_snapshot.py:29-78; no X-Ray tracing or Lambda Insights (firstsignal-stack.ts:129-139); triage latency stored per item, not as metric (triage.py:85). | Enable X-Ray active tracing (Powertools Tracer) to time each dependency call in intake; publish per-step latency metrics; consider Lambda Insights. |
| PERF02-BP03 | Performance Efficiency | Partially Implemented | Low | Memory differentiated (Uploads/PushSubscribe 256 MB, notifier 512 MB), but I/O-bound Intake, ReportsApi and Sitrep get 1024 MB x86_64 and 29 s timeouts with no measured tuning (firstsignal-stack.ts:129-139,168,176). | Run AWS Lambda Power Tuning on Intake, ReportsApi and Sitrep; evaluate arm64 (Graviton); set per-function timeouts from measured latency. |
| PERF02-BP04 | Performance Efficiency | Partially Implemented | Critical | Serverless services scale automatically, but Lambda account concurrency 10 and Bedrock RPM caused 3,555 Lambda and 358 Bedrock throttles; 772/1,200 reports, 181/288 critical, lost (before-harvey-1). | Raise Lambda concurrency and Bedrock RPM quotas to surge targets; persist reports first and buffer triage through SQS with bounded concurrency, so excess load queues instead of failing. |
| PERF02-BP05 | Performance Efficiency | Not Applicable |  | No self-managed compute; ML inference is consumed from managed Bedrock (Nova), Rekognition and Polly, so AWS manages accelerator selection (firstsignal-stack.ts:154-161). | — |
| PERF03-BP01 | Performance Efficiency | Implemented |  | DynamoDB for key-value reports and subscriptions, S3 for media, and a Location geofence collection for spatial routing (firstsignal-stack.ts:39-89). | — |
| PERF03-BP02 | Performance Efficiency | Partially Implemented | Low | On-demand capacity suits spiky load (firstsignal-stack.ts:41,48), but the time-sortable ULID is only the partition key, with no sort key, GSI or TTL for feed access (firstsignal-stack.ts:39-43). | Keep on-demand; add a GSI keyed on an incident/day bucket with createdAtMs sort key, and evaluate TTL plus warm throughput before disaster onset. |
| PERF03-BP03 | Performance Efficiency | Partially Implemented | Low | Only default DynamoDB CloudWatch metrics; the surge snapshot omits DynamoDB entirely (cw_snapshot.py:29-78); no Contributor Insights, alarms or Scan latency tracking. | Add DynamoDB SuccessfulRequestLatency, ConsumedReadCapacityUnits and ThrottledRequests to the surge snapshot and a dashboard; enable Contributor Insights on Reports. |
| PERF03-BP04 | Performance Efficiency | Not Implemented | High | GET /reports full-Scans and filters `since` in memory (reports_api.py:24-34); client omits `since` (api.ts:147), polls every 4 s (Console.tsx:18), sharing Intake's 10-slot concurrency; sitrep also scans (sitrep.py:23-30). | Query a time/priority GSI with incremental `since` cursors and paginated, size-bounded responses; cap sitrep to a recent-window Query; responses otherwise outgrow Lambda's 6 MB payload limit. |
| PERF03-BP05 | Performance Efficiency | Partially Implemented | Medium | CloudFront caches static assets (firstsignal-stack.ts:252-259), but no data caching: API Gateway cache off, no DAX/ElastiCache; every 4 s poll rebuilds the full list from a Scan (reports_api.py:24-40). | Cache the shared responder feed for a few seconds (API Gateway stage cache or a materialized feed item) so many consoles do not each trigger a Scan. |
| PERF04-BP01 | Performance Efficiency | Partially Implemented | Medium | CloudFront serves the site, but photos upload at full resolution with no client resize (Report.tsx:121,201), bytes forwarded to Nova (intake.py:58-59); single 1.8 MB JS bundle (web/dist/assets), no code splitting. | Downscale and compress photos client-side before upload, code-split the citizen /report route, and test submission over throttled 3G profiles typical of disaster networks. |
| PERF04-BP02 | Performance Efficiency | Implemented |  | CloudFront with OAC and HTTPS redirect, CDK defaults for compression and HTTP/2 (firstsignal-stack.ts:252-259); RestApi uses the CDK default edge-optimized endpoint (firstsignal-stack.ts:218-226). | — |
| PERF04-BP03 | Performance Efficiency | Not Applicable |  | No on-premises or hybrid connectivity; citizens and responders reach managed public endpoints over the internet (firstsignal-stack.ts:218-259). | — |
| PERF04-BP04 | Performance Efficiency | Not Applicable |  | No server fleet to balance; API Gateway, Lambda and CloudFront distribute requests natively (firstsignal-stack.ts:218-259). | — |
| PERF04-BP05 | Performance Efficiency | Partially Implemented | Low | Web Push with high urgency and TTL suits wrist alerts (index.mjs:56), but the responder console uses 4 s full-list HTTP polling instead of push (Console.tsx:18,117). | Stream feed deltas over API Gateway WebSocket or AppSync subscriptions; enable HTTP/2-and-3 on CloudFront to help lossy mobile networks. |
| PERF04-BP06 | Performance Efficiency | Implemented |  | Single US Region us-east-1 serving the Houston scenario (infra/bin/firstsignal.ts:23); US cross-Region inference profiles for Nova (firstsignal-stack.ts:148); CloudFront PriceClass_All edge delivery. | — |
| PERF04-BP07 | Performance Efficiency | Not Implemented | Low | No CloudFront or API Gateway access logs and no real-user monitoring; surge ran from one client location and reviewed only API Count/5XX (cw_snapshot.py:38,75-76). | Enable CloudFront standard logs and CloudWatch RUM on /report; compare API Gateway Latency against IntegrationLatency to separate network from backend time. |
| PERF05-BP01 | Performance Efficiency | Partially Implemented | Medium | Surge Lab CloudWatch snapshots located the bottlenecks (cw_snapshot.py:72-78), but production has no tracing, structured logs, custom metrics or dashboards; logging is print-only. | Instrument intake with Powertools (structured logs, metrics, tracing) and a correlation ID; build a dashboard covering intake, Bedrock and the critical-report journey. |
| PERF05-BP02 | Performance Efficiency | Implemented |  | Surge Lab replays a seeded 1,200-citizen disaster burst with realistic re-taps, reconciles against DynamoDB and captures CloudWatch (surge.py:1-5, reconcile.py:1, before-harvey-1/results.json). | — |
| PERF05-BP03 | Performance Efficiency | Not Implemented | Medium | No alarms, runbooks or automated responses; no degraded mode or fallback triage model, so throttling surfaces directly as HTTP 500 (intake.py:50-97, no try/except). | Wire throttle and 5XX alarms to automated actions, such as shedding sitrep load or switching to a lighter triage path, with verification and an operator override. |
| PERF05-BP04 | Performance Efficiency | Partially Implemented | Low | Supported runtimes (python3.13, Node 22; firstsignal-stack.ts:131,185) and recent web dependencies, but first-generation Nova v1 model IDs and no CI or dependency-update process to evaluate newer options. | Periodically benchmark newer Nova model generations and Lambda runtimes with Surge Lab; add automated dependency update checks. |
| PERF05-BP05 | Performance Efficiency | Not Implemented | Low | Metrics reviewed only ad hoc per surge run (evidence/before/surge/*); 0 dashboards and no scheduled performance review. | Hold a regular metrics review, and one after each surge test or incident, against KPI targets, tracking trends and action items. |
| COST01-BP01 | Cost Optimization | Not Implemented | Medium | Live: 0 AWS Budgets in the account; no cost forecast in README.md or repo, while public POST /reports (infra/lib/firstsignal-stack.ts:236) triggers several paid AI calls per request. | Create an AWS Budgets cost budget scoped to tag project=firstsignal with forecasted-spend alerts at 50/80/100% to a confirmed email/SNS subscriber. |
| COST01-BP02 | Cost Optimization | Not Implemented | Low | No cost goal or unit-cost target (e.g., cost per triaged report, idle-month ceiling) in README.md or repo; 0 budgets live to track one. | Set a cost-per-report target and an idle-month ceiling; track both monthly in Cost Explorer against the budget. |
| COST01-BP03 | Cost Optimization | Partially Implemented | Low | Stage tag (infra/bin/firstsignal.ts:27) and before/after stages (scripts/deploy.ps1:6) exist; no owner, end-date or decommission plan for the demo stack. | Add owner and expiry tags per stage; record lifecycle milestones and `cdk destroy` superseded stages (e.g., 'before') once the review completes. |
| COST01-BP04 | Cost Optimization | Partially Implemented | Low | Current choices: python3.13/Node 22 (firstsignal-stack.ts:131,185), Location Places v2 (intake.py:18), Nova models; but Lambda left on default x86_64 (stack:130-139); no review cadence. | Run a quarterly What's New/pricing check (Lambda arm64, Bedrock prompt caching, newer Nova models) and log adopt/reject decisions. |
| COST02-BP01 | Cost Optimization | Partially Implemented | Low | Stack-wide tags project and stage (infra/bin/firstsignal.ts:26-27); no component/owner tags; Nova calls use untagged system inference profile (firstsignal-stack.ts:148). | Activate project/stage as cost allocation tags; add component tags; use tagged Bedrock application inference profiles so Nova spend is attributable. |
| COST02-BP02 | Cost Optimization | Not Implemented | Low | Triage token usage captured (services/py/triage.py:85-86) but discarded; report stores only model and latency (intake.py:91-92); no cost-per-report metric. | Emit tokens, AI calls and Polly characters per report as EMF metrics; derive cost per triaged report from CUR by tag. |
| COST02-BP03 | Cost Optimization | Not Implemented | Medium | Live: 0 Budgets and 0 CloudWatch alarms account-wide; no anomaly alerting evidenced while unauthenticated POST /reports and /uploads (stack:236,241) drive paid usage. | Enable Cost Anomaly Detection (service and tag monitors) plus Bedrock/Polly usage alarms, alerting a confirmed subscriber. |
| COST03-BP01 | Cost Optimization | Partially Implemented | Low | All resources defined in one CDK stack with tags (firstsignal-stack.ts:32-292; bin:26-27); live: 0 AWS Config recorders and 0 CloudTrail trails record changes. | Enable AWS Config (or Resource Explorer) and a CloudTrail trail; periodically check stack drift and resources outside the stack. |
| COST03-BP02 | Cost Optimization | Partially Implemented | Low | Serverless-first, scales to zero; DESTROY/autoDeleteObjects enable clean teardown (stack:42,49,60-61,249-250); no standardized decommission process for demo stages. | Adopt a short decommission checklist (confirm unused, export data, restrict access, destroy) and schedule teardown of idle demo stages. |
| COST03-BP03 | Cost Optimization | Not Implemented | Medium | Live: Lambda log groups never expire; Media bucket has no lifecycle rules; Reports table has no TTL (stack:39-43,52-62); no retention policy exists. | Define retention, then set log retention (e.g., 30 days), S3 lifecycle (expire replies/transcripts, abort multipart) and DynamoDB TTL in CDK. |
| COST04-BP01 | Cost Optimization | Partially Implemented | Low | No VPC/NAT; single Region (infra/bin/firstsignal.ts:23); CloudFront fronts the SPA (stack:252-259); data-transfer cost components not documented. | Document transfer paths (CloudFront egress, API responses, presigned S3 GETs) and expected cost per report and per console-hour. |
| COST04-BP02 | Cost Optimization | Not Implemented | Low | No transfer model; console polls the full report list every 4 s (web/src/pages/Console.tsx:18,117), so egress grows with reports × open consoles. | Model bytes per report and per console-hour at Harvey scale (~56k reports/day) using Surge Lab runs. |
| COST04-BP03 | Cost Optimization | Partially Implemented | Low | CloudFront serves the SPA (stack:252), but listReports omits `since` (web/src/lib/api.ts:147) though supported (reports_api.py:26); photos uploaded unresized (Report.tsx:121). | Pass `since` for incremental polls and resize/compress photos client-side to cut egress, Lambda reads and Nova image tokens. |
| COST05-BP01 | Cost Optimization | Not Implemented | Low | README.md gives purpose and architecture but no cost, latency or availability requirements or trade-off priorities for this life-safety workload. | Document prioritized requirements (report durability, triage latency, cost ceiling per disaster day) to steer service trade-offs. |
| COST05-BP02 | Cost Optimization | Partially Implemented | Low | Per report: Rekognition ×2 (intake.py:56-57), Nova Micro (language.py:45-51), Nova Lite with image (triage.py:68-76), Polly neural (reply.py:51-52); no per-component cost analysis. | Break down per-report cost by service in Cost Explorer; Polly neural and Rekognition likely outweigh Nova tokens, so target them first. |
| COST05-BP03 | Cost Optimization | Implemented |  | Fully managed/serverless components (Lambda, DynamoDB on-demand, API Gateway, Bedrock, Cognito, Location) avoid server operations overhead (firstsignal-stack.ts:39-50,129-139,218-243). | — |
| COST05-BP04 | Cost Optimization | Implemented |  | No commercial licences: open-source web-push (services/notifier/package.json:13-15), React/MapLibre front end, AWS-native managed services. | — |
| COST05-BP05 | Cost Optimization | Partially Implemented | Medium | Strengths: tiered Nova models, maxTokens caps (triage.py:76; sitrep.py:44). Gaps: 4 s full-Scan polling (reports_api.py:28-33), unused moderation labels (intake.py:57), Polly default-on (intake.py:117). | Replace console polling with push (AppSync/WebSocket) or `since` queries on a GSI; act on or drop DetectModerationLabels; make spoken reply opt-in. |
| COST05-BP06 | Cost Optimization | Not Implemented | Low | Surge Lab snapshots invocations, throttles and errors only (tools/surge/cw_snapshot.py:27-53); no token, cost or Cost Explorer review evidence. | Add Bedrock token counts and per-service cost to Surge Lab outputs; review cost per run alongside reliability results. |
| COST06-BP01 | Cost Optimization | Not Implemented | Low | Surge Lab models load (1,200 citizens/120 s, README.md:59-65) but no cost model exists for idle months or Harvey-scale 56k reports/day (README.md:5). | Build a per-report × volume cost model (idle, normal, 7× surge) and validate it against billed Surge Lab runs. |
| COST06-BP02 | Cost Optimization | Partially Implemented | Low | Models sized to task (Micro translate, Lite triage, Pro sitrep); Lambdas fixed at 1024 MB x86_64 without tuning data (stack:130-139), though Intake mostly waits on I/O. | Run Lambda Power Tuning or Compute Optimizer per function; move to arm64 (Graviton) where dependencies allow. |
| COST06-BP03 | Cost Optimization | Implemented |  | Lambda, API Gateway and DynamoDB PAY_PER_REQUEST (firstsignal-stack.ts:41,48) scale with request volume automatically; no fixed capacity to size. | — |
| COST06-BP04 | Cost Optimization | Not Applicable |  | Single-team, single-stack prototype; no common functions duplicated across teams or accounts to consolidate (one code asset serves five functions, stack:129). | — |
| COST07-BP01 | Cost Optimization | Implemented |  | On-demand pricing everywhere (DynamoDB PAY_PER_REQUEST stack:41,48; Bedrock on-demand) fits near-zero baseline with disaster spikes; commitments would sit idle. | — |
| COST07-BP02 | Cost Optimization | Implemented |  | us-east-1 (infra/bin/firstsignal.ts:23) is among the lowest-priced Regions and close to Houston users; Nova via US cross-Region profile (stack:148). | — |
| COST07-BP03 | Cost Optimization | Not Applicable |  | No paid third-party products or agreements; Web Push uses browser push services via open-source web-push (services/notifier/package.json:13-15). | — |
| COST08-BP01 | Cost Optimization | Implemented |  | Demand profile analysed (Harvey ~56k vs ~8k calls/day, README.md:5) and simulated with seeded Surge Lab runs (tools/surge/scenario.py; before-harvey-1 results). | — |
| COST08-BP02 | Cost Optimization | Not Implemented | Medium | Synchronous intake, no queue; live: no stage throttling or WAF on public POST /reports and /uploads (stack:236,241); only cap is account concurrency 10. | Add an SQS buffer before AI triage and API/WAF rate limits on public routes to bound spend and smooth Bedrock usage. |
| COST08-BP03 | Cost Optimization | Implemented |  | Resources consumed only per request (Lambda, on-demand DynamoDB/Bedrock); Nova Pro sitrep runs only when a responder opens it (web/src/pages/Console.tsx:404). | — |
| COST09-BP01 | Cost Optimization | Cannot Determine |  | No review cadence or criteria in repo (`review/` folder empty); this WA review appears ad hoc. Need owner interview on review frequency and triggers. | Confirm with the owner; if absent, set a lightweight quarterly cost review scaled to spend. |
| COST09-BP02 | Cost Optimization | Not Implemented | Low | No optimization history: uniform 1024 MB Lambdas (stack:133) and full-table Scans per poll/sitrep (reports_api.py:28-33; sitrep.py:24-29) unchanged; no Compute Optimizer use evidenced. | After each surge run, review top cost drivers and ship one optimization (Scan→Query/GSI, memory tuning, log retention). |
| COST10-BP01 | Cost Optimization | Partially Implemented | Low | CDK IaC and scripts/deploy.ps1 automate build/deploy; custom resources load geofences (stack:74-88); no CI/CD or scheduled cost-hygiene automation (live: no pipeline). | Automate cost hygiene in IaC and a pipeline: log retention, S3 lifecycle, scheduled teardown of idle demo stages. |
| COST10-BP02 | Cost Optimization | Not Implemented | Low | No AI-assisted cost analysis (AWS assistant, natural-language Cost Explorer queries) evidenced; cost data not ready (0 budgets, Bedrock spend unattributed). | Once tags are active, use the AWS assistant for monthly natural-language cost reviews, with human approval of any change. |
| SUS01-BP01 | Sustainability | Not Implemented | Medium | No custom metrics, dashboards or budgets (discovery). Triage token usage is computed (services/py/triage.py:85-86) but discarded; only model and latency persist (intake.py:91-92). | Define RUE metrics, e.g., Lambda GB-seconds and Bedrock tokens per triaged report; persist token usage and emit them as CloudWatch EMF metrics. |
| SUS01-BP02 | Sustainability | Not Implemented | Low | 0 CloudWatch dashboards account-wide (discovery); no use of AWS Sustainability console or carbon footprint data evident in the repo. | Build a CloudWatch dashboard plotting RUE per report alongside account emissions from the AWS Sustainability console; review it monthly. |
| SUS01-BP03 | Sustainability | Not Implemented | Low | Region hard-pinned to us-east-1 (infra/bin/firstsignal.ts:23); no documented Region-selection criteria referencing grid carbon intensity or sustainability goals. | Document Region rationale; compare US Regions offering Nova on latency to Gulf Coast users and location-based grid data before adding Regions. |
| SUS02-BP01 | Sustainability | Implemented |  | All compute is Lambda (firstsignal-stack.ts:130-205), DynamoDB PAY_PER_REQUEST (41, 48), API Gateway, S3, CloudFront — scale with demand and to zero. Account concurrency cap 10 is a quota, not over-provisioning. | — |
| SUS02-BP02 | Sustainability | Partially Implemented | Low | Stages are IaC (scripts/deploy.ps1:6,25) with DESTROY/autoDeleteObjects (firstsignal-stack.ts:42,60-61); no ephemeral test stacks or automated teardown; surge tests run against the long-lived stack. | Deploy a per-test stage for Surge Lab runs and cdk destroy afterwards; set log retention so orphaned Lambda log groups expire. |
| SUS02-BP03 | Sustainability | Partially Implemented | Low | Model size tiered to task (Micro/Lite/Pro). But Python Lambdas default 1024 MB without profiling (firstsignal-stack.ts:133); Polly MP3 synthesized every report since client never sends wantsAudio (intake.py:117). | Right-size memory with AWS Lambda Power Tuning or Compute Optimizer; synthesize reply audio only when the citizen requests playback. |
| SUS02-BP04 | Sustainability | Not Applicable |  | No steady-state baseload: load near zero outside disasters (discovery); everything on-demand (firstsignal-stack.ts:41,48,130-139), so no provisioned or committed capacity to right-size. | — |
| SUS03-BP01 | Sustainability | Partially Implemented | Medium | GET /reports and sitrep full-Scan the table per call, filtering in memory (reports_api.py:28-34; sitrep.py:23-30); Transcribe path busy-waits 1 s polls (intake.py:172-178). Inputs bounded (intake.py:37). | Add a GSI (e.g., status/createdAtMs) and Query recent items; replace Transcribe polling with EventBridge job-state events; cache sitrep output briefly. |
| SUS03-BP02 | Sustainability | Not Implemented | High | Intake fully synchronous, no queue (intake.py:27-134); PutItem only after AI calls (97), so failures discard work. Surge: 3,555 Lambda and 358 Bedrock throttles; 2.54 attempts/citizen. | Persist the report first, enqueue to SQS, triage asynchronously with concurrency sized to Bedrock RPM; prioritise lifeThreat reports via a separate queue. |
| SUS03-BP03 | Sustainability | Partially Implemented | Low | Strong: Comprehend/Translate before LLM (language.py:35-41), Nova Micro/Lite, static vetted replies (reply.py:12-25). Gaps: Nova Pro sitrep regenerated per click, uncached (sitrep.py:11,40-45); photo analysed by Rekognition and Nova (intake.py:56-59). | Benchmark Nova Lite against Pro for sitrep; cache sitrep until data changes; drop DetectLabels if Nova vision alone meets triage accuracy. |
| SUS03-BP04 | Sustainability | Not Implemented | Medium | All six application Lambdas omit architecture, defaulting to x86_64 (firstsignal-stack.ts:130-139, 181-187); code is boto3 and pure-JS web-push, so arm64 has no blocker. | Set architecture: lambda.Architecture.ARM_64 (Graviton) in common props and WristNotifier; validate with a smoke and surge run. |
| SUS04-BP01 | Sustainability | Not Implemented | Medium | Lambda log groups never expire; Media bucket has no lifecycle (firstsignal-stack.ts:52-62); Reports table no TTL (39-43); reply MP3s and transcripts kept forever (intake.py:119-120,164-165). | Define a retention policy; set log retention (e.g., 30 days), S3 lifecycle expiring replies/ and transcripts/, DynamoDB TTL; purge synthetic runId test data. |
| SUS04-BP02 | Sustainability | Partially Implemented | Medium | CloudFront compression/caching on by CDK default (firstsignal-stack.ts:252-256); MP3 replies. But single 1.8 MB JS bundle, no code splitting (web/src/main.tsx:5-7); full-resolution photos uploaded unresized (Report.tsx:121). | Resize/compress photos client-side (e.g., ≤1600 px JPEG/WebP) before upload; lazy-load Console and Landing routes with React.lazy to shrink the citizen bundle. |
| SUS04-BP03 | Sustainability | Partially Implemented | Medium | Good: EventBridge-filtered async notifier (firstsignal-stack.ts:207-215), direct-to-S3 presigned uploads. Gap: console polls full list every 4 s (Console.tsx:18,117), never passing since (api.ts:147) though server supports it (reports_api.py:26). | Pass since for delta fetches, back off polling when idle or hidden, or push updates via API Gateway WebSocket or AppSync subscriptions. |
| FND01-BP01 | Cloud Foundations | Not Implemented | Medium | Single standalone account with no AWS Organizations evidence; stack pinned to that one account (infra/bin/firstsignal.ts:23). | Create an AWS Organization (or Control Tower landing zone) with a dedicated FirstSignal workload account, separate from the management account and other projects. |
| FND01-BP02 | Cloud Foundations | Cannot Determine |  | Personal single-owner account; named billing, security and operations owners and alternate contacts are not in the evidence pack. | Confirm named owners and record billing, security and operations alternate contacts in Account Management. |
| FND01-BP03 | Cloud Foundations | Not Implemented | Medium | Unrelated stacks (homesafe, `amplify-*`) share the account; before/after stages deploy to the same account (scripts/deploy.ps1:1-3); no dev/test/prod separation. | Move FirstSignal into its own accounts (at least non-prod and prod), isolated from other projects' stacks and credentials. |
| FND01-BP04 | Cloud Foundations | Partially Implemented | Low | Stages are CDK-parameterized and disposable (infra/bin/firstsignal.ts:8,18; RemovalPolicy.DESTROY firstsignal-stack.ts:42), but run in the shared account; surge tests hit the only deployment. | Use a sandbox account with budget alerts for experiments and surge tests; tag stacks with owner and expiry date for cleanup. |
| FND02-BP01 | Cloud Foundations | Cannot Determine |  | Root user MFA, absence of root access keys and alternate contacts were not collected in the discovery pack. | Provide IAM account summary (AccountMFAEnabled, AccountAccessKeysPresent) and alternate contacts; ensure root has MFA and no access keys. |
| FND02-BP02 | Cloud Foundations | Not Implemented | High | Deployer is an IAM user with long-lived access keys and AdministratorAccess (profile homesafe, scripts/deploy.ps1:25; README.md:51); static keys bypass MFA. | Replace IAM user keys with `aws login` or IAM Identity Center short-term credentials protected by MFA; then deactivate and delete the access keys. |
| FND02-BP03 | Cloud Foundations | Not Implemented | Medium | Human access is a local IAM user, not federated; no IAM Identity Center or external IdP evidence (README.md:51 requires profile homesafe). | Enable IAM Identity Center (account or organization instance) with MFA and least-privilege permission sets; retire IAM users for humans. |
| FND02-BP04 | Cloud Foundations | Cannot Determine |  | Joiner/mover/leaver process for AWS access, and who else holds credentials to this shared account, are not in the evidence pack. | Interview: document who has access, review cadence and offboarding steps; Identity Center groups simplify lifecycle management. |
| FND02-BP05 | Cloud Foundations | Partially Implemented | Medium | Workload roles use resource-scoped CDK grants (firstsignal-stack.ts:151-153,165-179), but AI actions use resource `*` (154-161,173) and deployer has AdministratorAccess. | Limit the deployer to assuming CDK bootstrap roles; scope bedrock:InvokeModel and other AI actions to specific model or inference-profile ARNs. |
| FND02-BP06 | Cloud Foundations | Not Implemented | Medium | No Organizations, so no SCPs or RCPs; no permissions boundaries in infra/lib/firstsignal-stack.ts; admin principal can disable logging or act in any Region. | In an Organization, apply SCPs (deny CloudTrail/GuardDuty tampering, restrict Regions to us-east-1); meanwhile apply permissions boundaries to the deployer. |
| FND02-BP07 | Cloud Foundations | Partially Implemented | Low | Buckets block public access and enforce TLS (firstsignal-stack.ts:53-54,247-248), CloudFront uses OAC (254); no aws:PrincipalAccount/PrincipalOrgID perimeter conditions on resource policies. | Add identity and resource perimeter conditions (aws:PrincipalOrgID, aws:ResourceAccount) via bucket policies and RCPs once in an Organization. |
| FND02-BP08 | Cloud Foundations | Not Implemented | Medium | Long-lived IAM user access keys in use; 0 Config recorders (no access-keys-rotated rule); no rotation or credential-report process in repo. | Eliminate long-term keys; until then rotate them at most every 90 days, review the IAM credential report monthly, enable access-keys-rotated rule. |
| FND02-BP09 | Cloud Foundations | Cannot Determine |  | IAM Access Analyzer (unused access) status and any permission-review cadence not collected; wildcard policies (firstsignal-stack.ts:160,173) suggest no review yet. | Provide Access Analyzer status; enable an unused-access analyzer and review its findings at each release. |
| FND02-BP10 | Cloud Foundations | Partially Implemented | Medium | Lambdas use IAM execution roles (short-lived credentials); no CI/CD; deploy and helper scripts use the human IAM user keys (scripts/deploy.ps1:25, scripts/probe_services.py:4). | When adding CI/CD, use GitHub OIDC federation to a scoped deploy role; never store IAM user keys in pipelines or tools. |
| FND03-BP01 | Cloud Foundations | Not Implemented | Low | No observability standard: Lambda log groups never expire, plain-text logs, no tracing or custom metrics, 0 dashboards (live account facts). | Define a baseline (log retention, structured JSON logs, X-Ray tracing, standard alarms per service) and codify it in the CDK app. |
| FND03-BP02 | Cloud Foundations | Not Applicable |  | Single standalone account; no other accounts exist to aggregate telemetry from. | — |
| FND03-BP03 | Cloud Foundations | Not Implemented | Medium | 0 CloudWatch alarms account-wide; SNS P1Alerts has 0 confirmed subscriptions; only EventBridge rule is GeofenceEnter (firstsignal-stack.ts:207-215); no security or Health event routing. | Create alarms (Lambda throttles/errors, API 5XX, Bedrock throttles) and EventBridge rules for AWS Health and security events to a confirmed SNS subscription. |
| FND04-BP01 | Cloud Foundations | Partially Implemented | Low | project and stage tags applied to all stack resources (infra/bin/firstsignal.ts:26-27); no owner or cost-center keys and no tag policy enforcement. | Define required tag keys (project, stage, owner, data-classification) and enforce them with tag policies or a CDK aspect check. |
| FND04-BP02 | Cloud Foundations | Partially Implemented | Low | Workload inventory exists only as the CDK/CloudFormation stack (infra/lib/firstsignal-stack.ts); 0 Config recorders; account shared with other projects' stacks. | Enable an AWS Config recorder and AWS Resource Explorer for an account-wide inventory, filtered by the project tag. |
| FND04-BP03 | Cloud Foundations | Not Applicable |  | Single-builder prototype with one CDK app; no multiple teams consuming shared patterns, catalogs or hardened images. | — |
| FND04-BP04 | Cloud Foundations | Partially Implemented | Low | Serverless only; AWS-managed runtimes python3.13/nodejs22 (firstsignal-stack.ts:131,185) are patched by AWS; no dependency-update mechanism (no CI, no Dependabot). | Add Dependabot or scheduled npm audit/pip-audit for services and web; track Lambda runtime deprecations through AWS Health. |
| FND04-BP05 | Cloud Foundations | Not Implemented | High | Lambda account concurrency limit is 10 (live); surge run hit 3,555 Lambda and 358 Bedrock throttles; no quota monitoring or increase requests. | Request Lambda concurrency (at least 1,000) and Bedrock RPM increases via Service Quotas; alarm on usage versus quota; re-check before each event. |
| FND04-BP06 | Cloud Foundations | Not Implemented | Medium | 0 AWS Backup plans; DynamoDB PITR disabled; RemovalPolicy.DESTROY and autoDeleteObjects on data stores (firstsignal-stack.ts:42,49,60-61). | Enable PITR, set RETAIN and deletion protection on Reports and Media, and add an AWS Backup plan selected by project tag. |
| FND04-BP07 | Cloud Foundations | Not Implemented | Medium | Single Region us-east-1 pinned (infra/bin/firstsignal.ts:23); no table, bucket or CloudFront origin replication or failover. | Define RTO/RPO; if justified, add a DynamoDB global table and S3 replication to a second Region with a documented failover runbook. |
| FND04-BP08 | Cloud Foundations | Partially Implemented | Low | Surge Lab load generator and reconciler exist (README.md:59-64, tools/surge/); AWS FIS returns SubscriptionRequiredException; tests run against the only deployment. | Run surge tests in a dedicated test account; enable AWS FIS (paid plan) for fault-injection experiments on Lambda and Bedrock dependencies. |
| FND05-BP01 | Cloud Foundations | Not Implemented | Medium | No cdk-nag or cfn-guard in infra/package.json:13-22; guardrails/ directory empty; no CI. Detectable misconfigurations shipped (PITR off, MFA off, wildcard IAM). | Add cdk-nag AwsSolutions checks (or cfn-guard on synthesized templates) to scripts/deploy.ps1 and fail the deployment on errors. |
| FND05-BP02 | Cloud Foundations | Cannot Determine |  | No documented break-glass procedure in repo; root user protection and any alternate administrative path are not in evidence. | Provide the break-glass design: root MFA custody, emergency role, alerting on its use, and periodic access tests. |
| FND05-BP03 | Cloud Foundations | Not Implemented | Medium | 0 CloudTrail trails; only the default 90-day management event history; no data events and no log-file validation. | Create a multi-Region CloudTrail trail to an encrypted, access-restricted S3 bucket with log-file validation; add S3 data events for the Media bucket. |
| FND05-BP04 | Cloud Foundations | Partially Implemented | Low | Lambda logs land in CloudWatch Logs by default but never expire; no API Gateway access logs, CloudFront/S3 logs or X-Ray traces (live). | Standardize locations: retention per policy, API and CloudFront access logs to a dedicated log bucket, X-Ray on API and Lambdas. |
| FND05-BP05 | Cloud Foundations | Not Implemented | Low | 0 AWS Config recorders; no configuration history beyond CloudFormation stack templates. | Enable AWS Config recording in us-east-1 with delivery to an S3 log bucket. |
| FND05-BP06 | Cloud Foundations | Not Implemented | Low | No Config rules, Security Hub (SubscriptionRequiredException) or remediation automation; non-compliant resources are neither flagged nor fixed. | Enable Config managed rules or a conformance pack and Security Hub when available; auto-remediate high-severity rules with SSM Automation. |
| FND05-BP07 | Cloud Foundations | Not Implemented | Medium | GuardDuty returns SubscriptionRequiredException (free-plan limits, scripts/probe_services.py:1); no threat detection while long-lived admin keys exist. | Upgrade the account plan and enable GuardDuty (including Lambda and S3 protection) with findings routed to a confirmed SNS email. |
| FND05-BP08 | Cloud Foundations | Not Implemented | Low | No Amazon Inspector Lambda scanning, dependency scanning or SBOM; no CI pipeline exists to host checks (no .github, no CodePipeline). | Enable Amazon Inspector Lambda scanning; add npm audit and pip-audit steps to scripts/deploy.ps1. |
| FND05-BP09 | Cloud Foundations | Not Implemented | Low | No CloudTrail trail, Detective, Security Lake or Athena log queries; investigations limited to 90-day event history and unexpiring Lambda logs. | After enabling CloudTrail, set up CloudTrail Lake or Athena tables for queries and document an investigation runbook. |
| FND05-BP10 | Cloud Foundations | Not Implemented | Low | No forensic account or evidence preservation: S3 versioning off, no Object Lock, no trail; RemovalPolicy.DESTROY with autoDeleteObjects (firstsignal-stack.ts:60-61). | Enable S3 versioning on Media, keep logs in a separate log-archive account, and document capture of Lambda versions and logs for investigations. |
| FND05-BP11 | Cloud Foundations | Partially Implemented | Medium | Default encryption only (AWS-owned DynamoDB keys, SSE-S3), TLS enforced (firstsignal-stack.ts:54,248); no KMS CMKs; VAPID private key plaintext in Lambda env (199). | Move the VAPID private key to Secrets Manager; adopt a KMS standard (CMKs for sensitive tables, buckets, SNS) and TLS 1.2 minimum via custom certificate. |
| FND06-BP01 | Cloud Foundations | Cannot Determine |  | Data Exports (CUR 2.0) and Cost Explorer configuration were not collected in the discovery pack. | Provide Data Exports status; if absent, enable a CUR 2.0 export to S3 with resource IDs and hourly granularity. |
| FND06-BP02 | Cloud Foundations | Partially Implemented | Low | project/stage tags (infra/bin/firstsignal.ts:26-27) are the only way to split this workload's cost from other projects; activation as cost allocation tags unknown. | Activate project and stage as cost allocation tags; define a Cost Category per project for the shared account. |
| FND06-BP03 | Cloud Foundations | Not Implemented | Medium | 0 AWS Budgets (live); unauthenticated POST /reports (firstsignal-stack.ts:236) triggers several Bedrock calls per request, so abuse drives spend without alerts. | Create monthly cost and credit budgets with email alerts, a project-tag budget, and a Cost Anomaly Detection monitor. |
| FND06-BP04 | Cloud Foundations | Not Applicable |  | No licensed software or third-party agreements; only managed AWS services and open-source packages (infra/package.json:13-22). | — |
| FND06-BP05 | Cloud Foundations | Not Applicable |  | Single personal account with one prototype; no organization or FinOps function to own organization-wide KPIs. | — |
| FND06-BP06 | Cloud Foundations | Not Applicable |  | On-demand serverless with near-zero baseline and disaster spikes (PAY_PER_REQUEST, firstsignal-stack.ts:41); no steady usage to commit to. | — |
| FND07-BP01 | Cloud Foundations | Not Applicable |  | No VPCs or hybrid connectivity: stack imports no aws-ec2 (firstsignal-stack.ts:5-20), Lambdas are not VPC-attached; only managed public endpoints. | — |
| FND07-BP02 | Cloud Foundations | Not Implemented | Medium | 0 WAF web ACLs (REGIONAL and CLOUDFRONT); public unauthenticated POST /reports and /uploads (firstsignal-stack.ts:236,241); no Shield Advanced or Firewall Manager. | Attach AWS WAF web ACLs with managed rule groups and rate-based rules to the CloudFront distribution and the API Gateway stage. |
| FND07-BP03 | Cloud Foundations | Not Applicable |  | No custom domains or private DNS; default `*.cloudfront.net` and execute-api hostnames; no Route 53 constructs (firstsignal-stack.ts:5-20). | — |

## Lens Findings — Generative AI Lens

**Lens scorecard:**

| Item | Result |
|---|---|
| Lens BPs (frozen lens manifest) | 51 |
| Implemented | 8 |
| Partially Implemented | 20 |
| Not Implemented | 8 |
| Not Applicable | 15 (RAG, agents, vector stores, model customisation and training) |
| Derived lens score | **3.0 / 5** |
| Risk | 3 Critical, 3 High, 10 Medium, 12 Low |

| BP ID | Status | Risk Level | Evidence | Recommendation |
|-------|--------|----------|----------|-----------------|
| GENCOST01-BP01 | Implemented |  | Tiered models by task: Nova Micro translation (language.py:15), Nova Lite multimodal triage (triage.py:8), Nova Pro only for on-demand responder sitrep (sitrep.py:11). | — |
| GENCOST02-BP01 | Partially Implemented | Medium | On-demand Bedrock suits near-zero baseline, but surge triage demand (~14 reports/s ≈ 840 RPM) exceeds 200 RPM Nova Lite quota; no provisioned-throughput or service-tier analysis. | Model surge token/RPM demand; pre-arrange quota increases and evaluate Provisioned Throughput or a priority service tier for triage during declared disasters; keep on-demand for baseline. |
| GENCOST02-BP02 | Not Applicable |  | No self-hosted model endpoints; all inference is on-demand serverless Amazon Bedrock (Converse), leaving no hosting infrastructure to right-size or schedule. | — |
| GENCOST03-BP01 | Partially Implemented | Low | Text capped at 2000 chars (intake.py:37); sitrep compacts reports to one line, latest 120 (sitrep.py:30-39); photos sent at original size (intake.py:58-60); token counts discarded. | Downscale photos to the model's effective resolution before Converse; persist inputTokens per call and alarm on prompt-size growth. |
| GENCOST03-BP02 | Implemented |  | maxTokens set on every call (triage.py:76; language.py:50,73; sitrep.py:44); prompts bound summary, rationale and sitrep length; normalize truncates fields (triage.py:106-107). | — |
| GENCOST03-BP03 | Not Implemented | Low | No cachePoint in any Converse call; static triage system prompt plus tool schema (triage.py:16-52) repeats per request but is likely below the minimum cacheable prefix. | Measure static-prefix tokens; if above the cache minimum add a cachePoint after system/tools, otherwise record caching as evaluated and not beneficial. |
| GENCOST03-BP04 | Not Implemented | Low | No guardrail exists (0 in account) and no guardContent input tags; citizen text is concatenated with metadata in one user content block (triage.py:59-67). | When adding the guardrail, wrap only citizen text/photo in guardContent tags with a per-request random tagSuffix; leave rubric and metadata untagged. |
| GENCOST04-BP01 | Not Applicable |  | No embeddings, vector store or RAG in the workload. | — |
| GENCOST05-BP01 | Not Applicable |  | No agents or autonomous loops; each request makes a fixed sequence of single-shot Converse calls. Transcribe polling loop (intake.py:172-178) is non-agentic, covered by framework pillars. | — |
| GENOPS01-BP01 | Partially Implemented | Medium | Surge Lab reconcile scores critical recall (reconcile.py:86-104; 98.1% P1/P2) but runs manually; no scheduled or pre-deploy evaluation, no over-triage or category accuracy. | Schedule Surge Lab evaluation and run it before every prompt/model change; track critical recall, over-triage rate and category accuracy against release-blocking thresholds. |
| GENOPS01-BP02 | Not Implemented | Medium | Responders can only PATCH status (reports_api.py:54-64); no way to correct AI priority/category or flag mis-triage; no citizen feedback channel. | Add responder priority/category override with reason in the console; store overrides as labelled feedback and monitor override rate per model and prompt version. |
| GENOPS02-BP01 | Not Implemented | High | No print/logging calls in services/py, no X-Ray tracing, no API access logs, no custom metrics; 0 alarms/dashboards while the surge produced 2,644 API 5XX. | Add structured JSON logs with correlation IDs (Powertools), X-Ray/ADOT tracing across API, Lambda and Bedrock, and alarms on 5XX, throttles and triage latency. |
| GENOPS02-BP02 | Partially Implemented | Medium | AWS/Bedrock metrics read only ad hoc (cw_snapshot.py:42-45,77-78; 358 throttles); 0 alarms; token usage returned but not stored (intake.py:91-92); invocation logging disabled. | Alarm on AWS/Bedrock InvocationThrottles, latency and errors per model; emit EMF metrics for tokens, priority mix and confidence per call; dashboard them. |
| GENOPS02-BP03 | Partially Implemented | Critical | Only cross-region profiles help; no API throttling, queue, backoff config or idempotency (clientReportId unused, intake.py:71). Surge: 358 Bedrock throttles; 181/288 critical reports lost overall. | Persist report first, buffer triage via SQS with rate-controlled consumers, configure adaptive retries with jitter, dedupe on clientReportId, and circuit-break to a degraded rule-based priority. |
| GENOPS03-BP01 | Partially Implemented | Medium | Prompts are source-controlled constants (triage.py:16-29, sitrep.py:14-19, language.py:47-48,70-71); no template versioning; records store triageModel but no prompt version (intake.py:91). | Version prompts (Bedrock Prompt Management or versioned files), store promptVersion with every triage record, and gate prompt changes on the evaluation set. |
| GENOPS03-BP02 | Not Applicable |  | No agents or RAG workflows; the general request-tracing gap is covered under GENOPS02-BP01. | — |
| GENOPS04-BP01 | Partially Implemented | Low | CDK defines all resources and TRIAGE_MODEL (firstsignal-stack.ts:148); LANGUAGE_MODEL/SITREP_MODEL only default in code; deployed manually via scripts/deploy.ps1. | Declare every model ID, guardrail and invocation-logging configuration in CDK, and run cdk deploy from a pipeline rather than a workstation. |
| GENOPS04-BP02 | Not Implemented | Medium | No CI/CD pipeline, no automated tests, single "before" stage; prompt or model changes ship without automated evaluation. | Add a pipeline with a staging stage that runs the Surge Lab golden set and blocks promotion when critical recall drops below an agreed threshold. |
| GENOPS05-BP01 | Not Applicable |  | No model customization; base Nova models with prompt and tool-schema engineering reach 98.1% critical recall, so customization is out of scope. | — |
| GENPERF01-BP01 | Partially Implemented | Medium | 16 synthetic templates, 6 languages, binary critical label only (corpus.py:3-5); category label exists (scenario.py:52) but unscored; no expected priority, adversarial or image-quality cases. | Build a versioned golden set with expected priority, category and unit per report, including adversarial, ambiguous, low-quality-photo and more-language cases; score each field. |
| GENPERF01-BP02 | Partially Implemented | Low | triageLatencyMs stored per report (intake.py:92); Surge Lab computes time-to-triage p50/p95; token counts dropped; no CloudWatch custom metrics. | Publish per-call latency, tokens and model ID as EMF metrics for every Converse call (triage, language, sitrep) and track p95 against an SLO. |
| GENPERF02-BP01 | Implemented |  | Surge Lab load-tests end to end: 1,200 citizens in 120 s with re-taps (surge.py, scenario.py:11); CloudWatch snapshot captured Bedrock invocations and throttles. | — |
| GENPERF02-BP02 | Implemented |  | Temperature 0 with forced toolChoice and JSON schema for triage (triage.py:75-76); temperature 0 for translation (language.py:50,73); 0.2 for sitrep (sitrep.py:44). | — |
| GENPERF02-BP03 | Partially Implemented | Low | Multimodal Nova Lite fits text+photo triage and reaches 98.1% recall; smoke_bedrock.py:9-10 checks model access only, with no side-by-side accuracy/latency comparison. | Run the golden set against candidate models (Nova Micro/Lite/Pro, others) via Bedrock Model Evaluation and record the selection rationale. |
| GENPERF03-BP01 | Implemented |  | All inference uses fully managed Amazon Bedrock from serverless Lambda; no self-managed GPU hosting. | — |
| GENPERF04-BP01 | Not Applicable |  | No vector embeddings or vector store. | — |
| GENPERF04-BP02 | Not Applicable |  | No vector embeddings or vector store. | — |
| GENREL01-BP01 | Partially Implemented | Critical | Cross-region profiles used, but quotas 200 RPM Lite/Micro, 25 RPM Pro vs ~840 triage RPM at peak; no queue, quota alarms or increases; 358 throttles measured. | Size required RPM/TPM from Surge Lab, request quota increases ahead of hurricane season, alarm on quota utilisation, and buffer triage behind SQS. |
| GENREL02-BP01 | Partially Implemented | Low | Lambda, API Gateway and DynamoDB are multi-AZ by default and inference uses us.* cross-region profiles; application runs only in us-east-1 with no failover. | Acceptable for prototype; for production define a standby Region with DNS failover, and use bedrock-runtime VPC endpoints in two or more AZs if Lambdas move into a VPC. |
| GENREL03-BP01 | Partially Implemented | Critical | No try/except around triage (intake.py:66-67); PutItem only after AI succeeds (intake.py:97), so any Bedrock error loses the report; no fallback model. Strengths: Nova translation fallback, P2 default (triage.py:91). | Persist the raw report before any AI call; on triage failure retry, fall back to another model, then store UNTRIAGED with a P1/P2 floor when lifeThreat is ticked. |
| GENREL03-BP02 | Not Applicable |  | No agentic workflows; single-shot Converse calls bounded by the 29 s Lambda timeout (firstsignal-stack.ts:134). | — |
| GENREL04-BP01 | Partially Implemented | Low | Prompts live as constants in source-controlled code; rollback only by redeploy; no catalog, version IDs or per-prompt change history. | Keep prompts in a versioned catalog (Bedrock Prompt Management) with immutable versions referenced by ID, enabling rollback without a code change. |
| GENREL04-BP02 | Partially Implemented | Low | Model IDs via env vars with code defaults (triage.py:8, language.py:15, sitrep.py:11); only TRIAGE_MODEL set in CDK; no approved-model list or fallback mapping. | Maintain a model catalog (CDK context or SSM/AppConfig) listing approved primary and fallback inference profiles per task, consumed by all functions. |
| GENREL05-BP01 | Implemented |  | All three models invoked through US cross-region inference profiles us.amazon.nova-lite/micro/pro-v1:0 (firstsignal-stack.ts:148, language.py:15, sitrep.py:11), distributing load across US Regions. | — |
| GENREL05-BP02 | Not Applicable |  | No embedding data or vector store to replicate. | — |
| GENREL05-BP03 | Not Applicable |  | No agents or agent capabilities in the workload. | — |
| GENREL06-BP01 | Not Applicable |  | No distributed training or high-performance compute tasks. | — |
| GENSEC01-BP01 | Partially Implemented | Medium | Action limited to bedrock:InvokeModel, but resource "*" for Intake and Sitrep (firstsignal-stack.ts:154-161,173), allowing any model; Intake is reachable unauthenticated via POST /reports. | Scope Intake to Nova Lite/Micro and Sitrep to Nova Pro inference-profile ARNs plus their underlying foundation-model ARNs in each destination Region. |
| GENSEC01-BP02 | Not Implemented | Low | Lambdas are not VPC-attached (firstsignal-stack.ts:130-139); Bedrock reached over its public regional endpoint with TLS; no bedrock-runtime interface endpoint or endpoint policy. | Acceptable for prototype; for production place functions in private subnets with a bedrock-runtime interface endpoint whose policy allows only the approved models. |
| GENSEC01-BP03 | Not Applicable |  | Models never access data stores: record_triage tool is schema-only (triage.py:31-52); application code, not the model, reads and writes DynamoDB and S3. | — |
| GENSEC01-BP04 | Not Implemented | Medium | Bedrock model invocation logging disabled; 0 CloudTrail trails (90-day event history only); 0 CloudWatch alarms; no monitoring of who or what invokes models. | Create a CloudTrail trail, enable invocation logging to a KMS-encrypted, access-restricted, retention-bound destination (PII present), and alarm on anomalous invocation volume. |
| GENSEC02-BP01 | Partially Implemented | High | 0 guardrails. Strengths: enum schema plus normalize (triage.py:31-52,90-109), static safety text (reply.py:10-24), sitrep "verify" caveat (Console.tsx:420). Gap: Translate unavailable, so Nova Micro rewrites safety guidance unchecked (language.py:67-77). | Ship pre-translated, human-vetted guidance per supported language as static text; add a Bedrock Guardrail with contextual grounding on sitrep and any model-translated output. |
| GENSEC03-BP01 | Not Implemented | Medium | 0 CloudTrail trails, 0 AWS Config recorders, GuardDuty/Security Hub not enabled, Bedrock invocation logging disabled: no control-plane or data-access audit for Bedrock. | Enable a CloudTrail trail with log-file validation, AWS Config, GuardDuty, and Bedrock invocation logging; review findings and alarm on Bedrock configuration changes. |
| GENSEC04-BP01 | Partially Implemented | Low | Prompts are immutable constants in the deployed Lambda package (triage.py:16-29, sitrep.py:14-19), so changes need deploy access; no catalog, approval workflow or integrity check. | When moving prompts to a catalog, restrict edit rights with IAM, require reviewed versions, and reference prompts by immutable version ARN. |
| GENSEC04-BP02 | Partially Implemented | High | Public POST /reports; citizen text (capped 2000 chars, intake.py:37) and photo go straight into prompts (triage.py:59-69); no prompt-attack filter; moderation labels ignored (intake.py:57,90). | Apply a Bedrock Guardrail (prompt-attack and image content filters) to citizen input, delimit untrusted text, act on moderation labels, and floor priority at P2 when lifeThreat is ticked. |
| GENSEC05-BP01 | Not Applicable |  | No agentic workflows; the forced tool call is structured output only, and the model executes no actions. | — |
| GENSEC06-BP01 | Not Applicable |  | No model training or fine-tuning data pipelines. | — |
| GENSUS01-BP01 | Implemented |  | Fully serverless: Lambda, API Gateway, on-demand DynamoDB and on-demand Bedrock scale to zero between disasters (firstsignal-stack.ts:39-50,129-139). | — |
| GENSUS01-BP02 | Not Applicable |  | No model customization. | — |
| GENSUS02-BP01 | Partially Implemented | Low | No S3 lifecycle rules or DynamoDB TTL (firstsignal-stack.ts:39-62); sitrep and console polling run full-table Scans (sitrep.py:23-29, reports_api.py:24-38); log groups never expire. | Add S3 lifecycle expiration and DynamoDB TTL per a retention policy, set log retention, and replace full Scans with a time-ordered GSI query. |
| GENSUS03-BP01 | Implemented |  | Smallest capable models on high-volume paths (Nova Micro, Nova Lite); Nova Pro reserved for responder-triggered sitrep; native Comprehend/Translate tried before the LLM (language.py:35-44). | — |

## Critical and High Risk Findings

The 41 Critical and High ledger rows, plus 6 lens rows, collapse into **six root causes**. Each Critical finding is expanded individually, and the High findings are expanded per root cause. Every ID refers back to its row in the Full BP Ledger.

### RC-1: Synchronous, quota-coupled intake loses life-safety reports under surge (Reliability, Performance, Sustainability, GenAI)

#### C-1 · REL01-BP03 · Reliability · Accommodate fixed service quotas and constraints through architecture (**Critical**)

- **Description:** the citizen's report travels through every downstream dependency inside a single synchronous request before it is saved. The account's hard limits sit directly in the user's path:
  - Lambda concurrency of 10
  - Bedrock 200 RPM for Nova Lite and Nova Micro
- **Evidence:**
  - `services/py/intake.py:45-97`: AI calls run before `PutItem`.
  - `infra/lib/firstsignal-stack.ts:130-139`: no reserved concurrency, no queue.
  - `evidence/before/surge/before-harvey-1/results.json`: **772/1,200 lost, 181/288 critical lost**.
  - `cloudwatch/numbers.json`: **3,555 Lambda throttles, 358 Bedrock throttles, 2,644 API 5XX**.
- **Impact × Likelihood:** Severe (people needing rescue are never seen) × High (measured at the workload's own target load) = **Critical**.
- **Recommendation:**
  1. Accept and persist first, using an API Gateway direct service integration with no Lambda in the accept path.
  2. Buffer in SQS, with a priority lane for life-threat reports.
  3. Drain at quota-aware concurrency.
- **Effort:** Medium (2–3 days).
- **AWS services:** API Gateway service integrations, DynamoDB, DynamoDB Streams or EventBridge Pipes, SQS with DLQs, Lambda event source mappings (`MaximumConcurrency`).

#### C-2 · REL04-BP02 · Reliability · Implement loosely coupled dependencies (**Critical**)

- **Description:** EventBridge already decouples the notifier, but intake is tightly coupled to six dependencies: Rekognition, Bedrock twice, Location, S3 and DynamoDB. A failure in any one of them loses the whole report.
- **Evidence:**
  - `intake.py:45-97`, with no try/except around the AI calls.
  - 63% of critical reports were lost in the surge test.
- **Impact × Likelihood:** Severe × High = **Critical**.
- **Recommendation:** split the work into *accept* and *understand* stages connected by a durable queue. Downstream failures then only delay triage; they never drop reports.
- **Effort:** Medium.
- **AWS services:** SQS, EventBridge Pipes, Lambda.

#### C-3 · REL05-BP01 · Reliability · Implement graceful degradation to transform applicable hard dependencies into soft dependencies (**Critical**)

- **Description:** Bedrock and Rekognition are hard dependencies. A throttle becomes HTTP 500 before persistence. Graceful fallbacks exist only for geocoding (`intake.py:144`) and reply translation (`language.py:76`).
- **Evidence:** `intake.py:66-67`, `intake.py:97`, and the 358 Bedrock throttles recorded during the surge.
- **Impact × Likelihood:** Severe × High = **Critical**.
- **Recommendation:**
  - Use a model fallback chain: Nova Lite, then Nova Micro, then a deterministic rules-based provisional triage that uses the life-threat flag and keywords.
  - Mark reports `PROVISIONAL` and re-triage them automatically when Bedrock recovers.
- **Effort:** Low–Medium.
- **AWS services:** Bedrock (cross-Region inference profiles), EventBridge Scheduler.

#### C-4 · PERF02-BP04 · Performance Efficiency · Configure and right-size compute resources (**Critical**, scaling ceiling)

- **Description:** the serverless services scale on their own, but the effective ceiling is 10 concurrent executions shared by every function. The console's polling (`GET /reports` every 4 s) also competes for those slots.
- **Evidence:**
  - `lambdaMaxConcurrent` = 10, equal to the account limit.
  - `Console.tsx:18,117`.
  - `reports_api.py:24-34`.
- **Impact × Likelihood:** Severe × High = **Critical**.
- **Recommendation:**
  - Remove compute from the accept path.
  - Set reserved concurrency per consumer as bulkheads.
  - Request a quota increase as defence in depth.
- **Effort:** Low–Medium.

#### C-5 · OPS06-BP01 · Operational Excellence · Use alarms to detect failures (**Critical**, covered under RC-2 below)

#### Lens Criticals

These have the same root cause:
- **GENOPS02-BP03:** mitigate the risk of system overload.
- **GENREL01-BP01:** scale and balance foundation-model throughput. Peak demand of about 840 triage RPM vs a 200 RPM quota.
- **GENREL03-BP01:** gracefully recover from failure. No fallback model.

#### High findings in RC-1

| ID | Finding | Recommendation |
|---|---|---|
| **REL04-BP04** | Idempotency missing. The client reuses `clientReportId` on retries (`Report.tsx:44,131`), but the server mints a new `reportId` (`intake.py:36`). Result: 3 duplicates and 9 reports stored but shown to the citizen as failed. | Conditional put on `clientReportId`. |
| **REL05-BP02** | No API throttling or usage plans on public intake (`firstsignal-stack.ts:236`). | — |
| **REL05-BP03** | Default retries with no adaptive or jitter configuration (`intake.py:16-20`, `triage.py:7`). Citizens re-tap an average of 2.54 times. | — |
| **REL05-BP07** | No emergency levers, for example store-only mode or skipping Polly or translation. | — |
| **REL07-BP01** and **REL07-BP03** | No headroom for a 7× disaster spike. | — |
| **REL10-BP03** | No bulkheads: no reserved concurrency (`firstsignal-stack.ts:130-139`). | — |
| **REL11-BP05** | Intake collapsed bimodally under surge, with only 35.7% of reports triaged. Static stability is not in place. | — |
| **REL01-BP01**, **REL01-BP04**, **REL01-BP06**, **FND04-BP05** | Quotas not inventoried, alarmed or sized. | — |
| **PERF01-BP01** | No throughput target, even though `README.md:5` cites the Harvey 7× surge. | — |
| **PERF03-BP04** | Full-table Scan with in-memory `since` filtering. | — |
| **SUS03-BP02** | No load buffering. Failed work is discarded and redone. | — |

> **Reviewer calibration note (REL11-BP03):** the ledger evidence says "13 of 65 stored P1 never routed", and that count overstates the problem.
> - Some of those reports fall outside every team geofence by design: the scenario's North Houston hotspot has no team.
> - Others were still being routed when reconciliation stopped, because the routed count was still rising.
>
> The finding still stands: the notifier target has no DLQ and failed intakes are never reprocessed. The count should not be read as 13 lost alerts.

### RC-2: No detection, alerting or on-call (Operational Excellence, Reliability, Security)

#### C-5 · OPS06-BP01 · Use alarms to detect failures (**Critical**)

- **Description:** the account has **0 CloudWatch alarms**. During the surge, 2,644 API 5XX errors and 3,555 throttles happened while 181 critical reports were being lost, and nobody was notified. The loss was discovered only by offline reconciliation.
- **Evidence:** live `DescribeAlarms` returned 0, and `cloudwatch/numbers.json` shows the surge metrics.
- **Impact × Likelihood:** Severe × High = **Critical**.
- **Recommendation:**
  - Define CDK alarms for:
    - intake 5XX rate
    - Lambda throttles and concurrency
    - Bedrock InvocationThrottles
    - queue age and DLQ depth (once RC-1 is in place)
  - Route the alarms to a **confirmed** on-call SNS subscription.
  - Add a dashboard.
- **Effort:** Low.
- **AWS services:** CloudWatch alarms and dashboards, SNS.

#### High findings in RC-2

| ID | Finding |
|---|---|
| **OPS01-BP01** | No structured logs or metrics. Token usage is computed (`triage.py:85-86`) and then thrown away. |
| **OPS06-BP03** | The P1Alerts topic has 0 confirmed subscriptions. `alertEmail` is never passed (`deploy.ps1:25`). |
| **OPS05-BP02** | No incident playbooks. |
| **REL06-BP01** and **REL06-BP03** | Only default metrics and no notifications. |
| **REL11-BP01** | No canaries or health checks. |
| **REL11-BP06** | No status communication to citizens or responders. |
| **PERF01-BP04** | No performance alarms. |
| **SEC04-BP01** | 0 CloudTrail trails, no API Gateway or CloudFront access logs, and Bedrock invocation logging disabled. |
| **GENOPS02-BP01** (lens) | Application layers are not monitored. |

### RC-3: No data protection, backup or disaster recovery for life-safety records (Reliability)

| ID | Finding |
|---|---|
| **REL09-BP01**, **REL09-BP03** | PITR is **disabled** and deletion protection is off. Removal policy is `DESTROY` (`firstsignal-stack.ts:42,49,60`). The Media bucket has no versioning and uses `autoDeleteObjects`. There are 0 AWS Backup plans. |
| **REL13-BP01**, **REL13-BP02** | No RTO or RPO is defined, and there is no DR strategy. The stack runs in a single Region (`infra/bin/firstsignal.ts:23`). |
| **REL10-BP01** | The stack runs in a single Region. |
| **REL11-BP07** | No SLO is defined. |

- **Recommendation:**
  - Enable PITR and deletion protection, use `RETAIN` removal policies, and turn on S3 versioning. These are quick wins.
  - Define SLOs, for example "99.9% of reports durably accepted within 5 s at 10× baseline", and an RTO/RPO.
  - Plan a pilot-light DR deployment using DynamoDB global tables.
- **Effort:**
  - Quick wins: Low.
  - DR: High.

### RC-4: Unprotected public AI endpoints (Security, GenAI)

| ID | Finding | Recommendation |
|---|---|---|
| **SEC05-BP03** | There are 0 WAF web ACLs and no stage throttling on the unauthenticated `POST /reports` and `/uploads` routes. A flood of requests would deny intake; the surge test shows that roughly 14 requests per second is already enough. | Attach WAF to both API Gateway and CloudFront, using rate-based rules, Bot Control and IP reputation. Set the thresholds above legitimate disaster demand. |
| **GENSEC04-BP02** | Citizen text and photos go straight into prompts with no prompt-attack filter. Moderation labels are computed but ignored (`intake.py:57,90`). | Add a Bedrock Guardrail with prompt-attack and content filters, applied in the asynchronous worker so the accept path stays fast. |
| **GENSEC02-BP01** | Translate is unavailable in this account, so Nova Micro rewrites the vetted safety guidance without any checks (`language.py:67-77`). | Ship human-reviewed pre-translated guidance. |

### RC-5: No automated tests, deployment safety or rollback (Operational Excellence, Reliability)

| ID | Finding |
|---|---|
| **OPS03-BP02** | No automated tests. `package.json` says "no test specified", and the triage golden set never gates a change. |
| **OPS04-BP02** | Nothing can trigger a rollback. |
| **REL08-BP02** | `deploy.ps1` deploys straight to the only stage using `--require-approval never`. |

- **Recommendation:**
  1. Add unit and API tests.
  2. Make the Surge Lab critical-recall check a release gate.
  3. Add a CI pipeline with alarm-based rollback using CodeDeploy for Lambda.
- **Effort:** Medium–High.

### RC-6: Account foundations (Cloud Foundations, scored separately)

**FND02-BP02:**
- **Finding:** deployments use an IAM user with long-lived access keys and AdministratorAccess (`scripts/deploy.ps1:25`). The key value was not inspected.
- **Recommendation:** move to short-term credentials, with `aws login` or IAM Identity Center and MFA, then deactivate the keys.

## Medium Risk Findings

There are 98 Medium findings, condensed below. The dominant themes are:
- data lifecycle and retention: logs never expire, no S3 lifecycle, no DynamoDB TTL
- least privilege: `Resource: *` for AI actions (`firstsignal-stack.ts:154-161`), and no per-team authorization on the responder API
- secrets: the Web Push VAPID private key is held in plaintext Lambda environment configuration (`firstsignal-stack.ts:199`), with the value not reproduced here
- identity hardening: MFA off, ID token held in `localStorage`
- missing web security headers: no CSP or HSTS response-headers policy
- missing tracing
- missing cost guardrails

| ID | Pillar | Title | Gap (evidence) | Recommendation |
|----|--------|-------|----------------|----------------|
| OPS01-BP02 | Operational Excellence | Develop user experience telemetry | Surge Lab measures citizen outcomes (surge.py:75-76; results.json timeToVisibleS, meanAttemptsPerCitizen)… | Add CloudWatch RUM to the PWA and a Synthetics canary submitting a synthetic report end to end every 5… |
| OPS01-BP03 | Operational Excellence | Develop dependency telemetry | AWS-vended Bedrock/Lambda metrics exist (cw_snapshot.py:26-47), but dependency failures are swallowed… | Emit per-dependency latency, error and throttle metrics (Bedrock, Location, Polly, Web Push); log every… |
| OPS01-BP04 | Operational Excellence | Develop distributed tracing | Lambda common props have no tracing (infra/lib/firstsignal-stack.ts:129-139); API stage untraced (220);… | Enable X-Ray/ADOT active tracing on API Gateway and all Lambdas; record reportId as a trace annotation… |
| OPS02-BP01 | Operational Excellence | Develop key performance indicators | Strong outcome KPIs defined in tools/surge/reconcile.py:93-108 (lostCritical, criticalRecallP1P2,… | Set targets (for example 0 critical reports lost, P1 time-to-alert p95 under 30 s) and publish these KPIs… |
| OPS02-BP02 | Operational Excellence | Create actionable insights with dashboards | Live: 0 CloudWatch dashboards. Only ad hoc post-test widget PNGs via GetMetricWidgetImage… | Define a CDK CloudWatch dashboard reusing the cw_snapshot widgets plus KPI metrics (intake success, critical… |
| OPS02-BP03 | Operational Excellence | Regularly analyze workload metrics | Metrics analyzed only per surge run (tools/surge/cw_snapshot.py:70-81 to numbers.json); no review cadence or… | Schedule weekly metric reviews against KPI targets; add CloudWatch anomaly detection on intake errors and… |
| OPS02-BP04 | Operational Excellence | Regularly analyze workload logs | No print/logging calls anywhere in services/py; live: Lambda log groups never expire; no metric filters or… | Adopt structured JSON logging, set 30-90 day retention, and save Logs Insights queries for failed intakes by… |
| OPS03-BP01 | Operational Excellence | Adopt a configuration, build, and release pipeline | Strength: CDK IaC plus scripted build/deploy with account guard (deploy.ps1:12-26; assert-naomi.ps1:4-10),… | Move deploy.ps1 steps into a CodePipeline or GitHub Actions pipeline with synth, cdk diff review, and… |
| OPS03-BP04 | Operational Excellence | Fully automate integration and deployment | No CI/CD (no .github, no CodePipeline); single local commit; every deploy runs manually from a developer… | Automate build, test and deploy on merge to main with staged promotion (staging then prod); stop manual CLI… |
| OPS04-BP01 | Operational Excellence | Employ and test safe deployment strategies | Single stage, single account; Lambdas deployed all at once with no aliases or CodeDeploy… | Add a staging stack and deploy Lambdas through aliases with CodeDeploy canary; prohibit hotswap outside… |
| OPS04-BP03 | Operational Excellence | Develop and test rollout for consuming external dependencies | Model IDs pinned (firstsignal-stack.ts:148; language.py:15); lockfiles; pre-build probes (probe_services.py,… | Pin SDK versions; test model and library upgrades in a staging stack with the Surge Lab golden set; document… |
| OPS05-BP01 | Operational Excellence | Develop and test runbooks to perform procedures | Deploy and Surge Lab procedures documented and scripted (README.md:49-65; deploy.ps1). No runbooks for quota… | Write tested runbooks, as code where possible, for quota increases, key rotation, responder user management,… |
| OPS05-BP04 | Operational Excellence | Assess operational readiness | Readiness tested pre-launch via Surge Lab (evidence/before/surge/before-harvey-1/results.json) and this… | Adopt an ORR checklist (alarms, runbooks, quotas, rollback, data protection) as a launch gate and re-run it… |
| OPS06-BP02 | Operational Excellence | Automate responses to events | App-level self-healing only: stale push subscriptions auto-deleted (index.mjs:59-60), Comprehend/Translate… | Wire alarms to automated actions (shed sitrep and console polling load, page on-call); add EventBridge retry… |
| SEC01-BP01 | Security | Separate workloads using accounts | Account and Region pinned (infra/bin/firstsignal.ts:23) and asserted (scripts/assert-naomi.ps1:4-11), but… | Move production into a dedicated account under AWS Organizations with SCPs; keep dev/test and surge testing… |
| SEC01-BP02 | Security | Identify and validate control objectives | No documented control objectives or compliance mapping for GPS and medical data; 0 AWS Config recorders;… | Define control objectives for location and health data, map each to a technical control, and validate them… |
| SEC01-BP05 | Security | Automate deployment of standard security controls | CDK codifies BPA, enforceSSL, OAC and Cognito authorizers (stack:53-54,232-243,254), but no automated… | Add cdk-nag (AwsSolutions pack) to synth and deploy an account security baseline (CloudTrail, Config, IAM… |
| SEC01-BP06 | Security | Identify threats and prioritize mitigations using a threat model | No threat model in repo (review/ and guardrails/ directories are empty); unmodelled threats evident:… | Run a STRIDE threat model (e.g., Threat Composer) covering intake abuse, LLM prompt injection and responder… |
| SEC02-BP01 | Security | Identify principals and identity use-cases | Principals are distinct: anonymous citizens, Cognito responders (stack:116-126), Lambda roles. Responder… | Require MFA (TOTP or passkeys) for responders, move to SRP or managed login with PKCE, and document the… |
| SEC02-BP02 | Security | Use temporary credentials | Lambdas use role STS credentials; Cognito tokens and presigned URLs expire. Location API key has… | Give the map key an expiry and rotate it; deploy with IAM Identity Center short-term credentials instead of… |
| SEC02-BP03 | Security | Store and use secrets securely | VAPID private key is a plaintext Lambda env var (stack:199), so also a literal in the CloudFormation… | Store the VAPID private key in Secrets Manager (KMS-encrypted), grant WristNotifier read access, fetch it at… |
| SEC02-BP05 | Security | Audit and rotate credentials periodically | No rotation for any credential: Location map key never expires (stack:93), static VAPID keypair… | Automate rotation: map key expiry with scheduled re-issue, VAPID rotation via Secrets Manager, and periodic… |
| SEC03-BP01 | Security | Grant least privilege access in workload components | CDK grants are scoped per function (stack:151-179), but Bedrock, Rekognition, Polly, Transcribe and… | Scope bedrock:InvokeModel to the specific Nova inference-profile and model ARNs; restrict Intake S3 access… |
| SEC04-BP02 | Security | Prepare metrics, alarms, and dashboards | 0 CloudWatch alarms and 0 dashboards account-wide; GuardDuty and Security Hub unavailable… | Alarm on API request-rate spikes, 4XX/5XX, Lambda throttles and Cognito sign-in failures; route alarms to a… |
| SEC05-BP04 | Security | Automate network protection | No automated network protection: no WAF managed rule groups, no Firewall Manager, no Shield Advanced (Shield… | Define WAF web ACLs with AWS Managed Rules in CDK so protection deploys with the stack; automate IP-set… |
| SEC06-BP01 | Security | Perform vulnerability management | No Inspector Lambda scanning, no dependency audit or Dependabot (no .github); caret version ranges… | Enable Amazon Inspector Lambda code and dependency scanning; add npm audit and pip-audit to the deploy path… |
| SEC07-BP01 | Security | Understand your data classification scheme | No classification scheme for stored GPS coordinates, medical free text, contact details, photos and voice… | Classify report fields (e.g., GPS, medical and contact as Restricted) and tag the Reports table and Media… |
| SEC07-BP02 | Security | Apply data protection controls based on data sensitivity | Baseline controls exist (BPA, TLS, Cognito-gated reads) but none tied to sensitivity: every responder sees… | Tie controls to classification: restrict detail and media access by team or role, shorten presigned… |
| SEC07-BP04 | Security | Define scalable data lifecycle management | No retention rules: no DynamoDB TTL, no S3 lifecycle on photos, voice, transcripts and replies, Lambda logs… | Define retention per class: DynamoDB TTL on reports, S3 lifecycle expiry per prefix, log retention, and… |
| SEC08-BP03 | Security | Automate data at rest protection | No automated data-at-rest protection: 0 Config recorders, PITR disabled, deletion protection off, versioning… | Enable PITR and deletion protection on Reports, versioning on Media, RETAIN removal policies, AWS Backup… |
| SEC08-BP04 | Security | Enforce access control | Table access only via CDK-scoped IAM grants; buckets private. But client-supplied photoKey/audioKey… | Validate photoKey and audioKey against the uploads/ prefix server-side, scope responder reads by team, and… |
| SEC09-BP03 | Security | Authenticate network communications | Responder routes use the Cognito authorizer (stack:232-243); AWS calls are SigV4; pushes are VAPID-signed.… | Issue short-lived anonymous intake credentials (e.g., Cognito identity pool guest access) and add WAF… |
| SEC10-BP02 | Security | Develop incident management plans | No incident management plan in the repository (only README.md and scenario/ATTRIBUTION.md docs); no… | Write an incident response plan covering data exposure, intake abuse and responder compromise, with roles,… |
| SEC10-BP03 | Security | Develop and test security incident response playbooks | No security playbooks for likely events: leaked VAPID key, report flooding, compromised responder account,… | Write playbooks for those scenarios (revoke Cognito tokens, rotate VAPID and map keys, apply WAF blocks) and… |
| SEC11-BP02 | Security | Follow established secure coding guidelines | Inputs allowlisted (lat/lon, contentType, status, team) and LLM output enum-normalised (triage.py:90-109).… | Add a Bedrock Guardrail with prompt-attack filters, act on moderation labels, use presigned POST with… |
| SEC11-BP03 | Security | Automate testing throughout the development and release lifecycle | No automated tests or security scans: test scripts are placeholders (infra/package.json:7,… | Add unit tests, SAST (e.g., Semgrep or Bandit), dependency scanning and cdk-nag, and run them automatically… |
| SEC11-BP07 | Security | Deploy software programmatically | Deployed programmatically with CDK, but by hand from a laptop with --require-approval never and optional… | Move deploys to a CI/CD pipeline with least-privilege roles, security approval of cdk diff, and a staging… |
| REL01-BP02 | Reliability | Manage service quotas across accounts and regions | Single account and Region pinned (infra/bin/firstsignal.ts:23); no per-account/Region quota tracking; any… | Track quotas per account and Region with Service Quotas; replicate Lambda and Bedrock increases to every… |
| REL01-BP05 | Reliability | Automate quota management | No quota automation: no Quota Monitor, no Service Quotas request templates; quotas absent from CDK app and… | Deploy Quota Monitor for AWS or Service Quotas request templates to track utilization and automate increase… |
| REL02-BP01 | Reliability | Use highly available network connectivity for your workload public endpoints | CloudFront (infra/lib/firstsignal-stack.ts:252-259) and regional API Gateway (218-226) are managed HA… | Attach AWS WAF (rate-based plus managed rules) to CloudFront and API Gateway; consider a Route 53 custom… |
| REL03-BP01 | Reliability | Choose how to segment your workload | Functions split per route (firstsignal-stack.ts:141-205), but Intake bundles transcription, translation,… | Segment intake into accept/persist and asynchronous triage, routing and reply stages (SQS or Step Functions)… |
| REL03-BP03 | Reliability | Provide service contracts per API | Contracts implicit: client TS interfaces (web/src/lib/api.ts:44-69), triage tool schema (triage.py:31-52);… | Publish an OpenAPI spec with JSON Schema models and API Gateway request validators for POST /reports and… |
| REL04-BP01 | Reliability | Identify the kind of distributed systems you depend on | Dependencies listed (README.md:18-34), geocode treated as soft (intake.py:144), but intake designed as hard… | Classify intake as accept-then-process; document each dependency (Bedrock, Rekognition, Location, Polly,… |
| REL04-BP03 | Reliability | Do constant work | Console polls every 4 s (web/src/pages/Console.tsx:18,117) a full-table Scan (reports_api.py:28-33); cost… | Serve a fixed-size periodically materialized snapshot (S3/CloudFront) or since-cursor queries on a GSI… |
| REL05-BP04 | Reliability | Fail fast and limit queues | Early 400 validation (intake.py:31-34), but unbounded while-True Transcribe poll (172-178); up to 29 s… | Bound every wait to a request deadline, move Transcribe to async completion events, and shed load early… |
| REL05-BP05 | Reliability | Set client timeouts | Lambda timeouts set (firstsignal-stack.ts:134 29 s; 187 20 s), but boto3 clients lack connect/read timeouts… | Set botocore connect/read timeouts per dependency within the 29 s budget (e.g., Bedrock 10 s); add… |
| REL06-BP02 | Reliability | Define and calculate metrics (Aggregation) | 0 dashboards, no metric filters or EMF metrics; KPIs (lost, time-to-triage, P1 routed) computed only offline… | Define operational KPIs (intake success rate, time-to-triage p95, P1 routed ratio) as CloudWatch metrics on… |
| REL06-BP04 | Reliability | Automate responses to alarms | No alarms and no automated responses (no EventBridge or SSM Automation remediation) in the stack or account. | Wire alarms to automated actions (e.g., EventBridge-triggered Lambda or SSM Automation flipping a store-only… |
| REL06-BP05 | Reliability | Analyze logs | Unstructured print/console.error only; no correlation IDs, API access logs or saved Logs Insights queries;… | Adopt structured JSON logging with reportId correlation, enable API access logs, save Logs Insights failure… |
| REL06-BP07 | Reliability | Monitor end-to-end tracing of requests through your system | No X-Ray on Lambda (common props firstsignal-stack.ts:130-139) or API Gateway; no trace propagation across… | Enable X-Ray active tracing on API Gateway and all Lambdas (Powertools Tracer); annotate traces with… |
| REL08-BP01 | Reliability | Use runbooks for standard activities such as deployment | Scripted deploy (scripts/deploy.ps1, scripts/assert-naomi.ps1) and README deploy steps; no rollback,… | Write versioned runbooks for deploy, rollback, quota increase and surge response alongside the code. |
| REL08-BP03 | Reliability | Integrate resilience testing as part of your deployment | Surge Lab runs manually, not in deployment; no resilience or fault tests gate changes; FIS returns… | Run a short surge plus dependency-failure test (simulated Bedrock throttling) in a pre-prod stage as a… |
| REL08-BP04 | Reliability | Deploy using immutable infrastructure | CDK deploys new Lambda assets, but functions update $LATEST in place (no versions, aliases or canary);… | Publish Lambda versions with aliases and CodeDeploy canary/linear shifting with alarm rollback; restrict… |
| REL08-BP05 | Reliability | Deploy changes with automation | deploy.ps1 automates build and cdk deploy but runs manually from a workstation; no CI/CD pipeline, staging… | Create a pipeline (CodePipeline or GitHub Actions with OIDC) promoting through staging to prod with tests… |
| REL09-BP02 | Reliability | Secure and encrypt backups | No backups exist to secure (0 Backup plans, PITR off); tables use AWS-owned default SSE; no backup vault or… | Use an AWS Backup vault encrypted with a customer-managed KMS key and a restrictive vault access policy. |
| REL09-BP04 | Reliability | Perform periodic recovery of the data to verify backup integrity and processes | No restore tests or recovery procedures; no backups exist to restore. | Schedule AWS Backup restore testing and validate restored report data against expected item counts. |
| REL09-BP05 | Reliability | Implement cyber resilience for backup data | Single account; no logically air-gapped vault, Vault Lock or cross-account backup copy; DESTROY policies let… | Copy backups to a logically air-gapped vault or separate account protected with Vault Lock (compliance mode). |
| REL11-BP02 | Reliability | Fail over to healthy resources | AZ failover handled by managed services; Bedrock cross-Region profile (firstsignal-stack.ts:148); no… | Fail over triage to a fallback model then rule-based priority on throttling; add CloudFront origin group;… |
| REL11-BP04 | Reliability | Rely on the data plane and not the control plane during recovery | Request path uses data-plane APIs (PutItem, Converse, BatchEvaluateGeofences), but recovery needs… | Pre-provision capacity and keep runtime levers in data-plane stores (AppConfig or DynamoDB flags) so… |
| REL12-BP01 | Reliability | Use playbooks to investigate failures | No playbooks for investigating throttling, Bedrock errors, lost or unrouted reports; no playbook files in… | Write playbooks for intake 5XX, Lambda/Bedrock throttling and unrouted P1 reports, with the metrics and Logs… |
| REL12-BP04 | Reliability | Test resilience using chaos engineering | No fault injection experiments; FIS returns SubscriptionRequiredException; Surge Lab exercises load only,… | Inject dependency faults (Bedrock throttling, Rekognition errors, Lambda throttling) via FIS or code-level… |
| REL12-BP05 | Reliability | Conduct game days regularly | No game days involving responders or operators; one scripted surge run with no exercised response procedures. | Run periodic disaster-surge game days with responders and on-call, exercising levers, alarms and playbooks. |
| REL13-BP03 | Reliability | Test disaster recovery implementation to validate the implementation | No DR implementation exists to test; no restore or failover tests. | Once DR exists, test restore and failover regularly and record achieved RTO/RPO. |
| REL13-BP05 | Reliability | Automate recovery | CDK can rebuild infrastructure (scripts/deploy.ps1), but environment is pinned to us-east-1… | Parameterize the Region in CDK, automate restore from backups and DNS failover (Route 53 health checks or… |
| PERF01-BP02 | Performance Efficiency | Evaluate the trade-offs between performance and other non-functional requirements | Some deliberate trade-offs (static vetted guidance, reply.py:10-11; small Nova models for routine steps),… | Record ADRs weighing rich synchronous reply versus durability/throughput; prefer persist-first intake with… |
| PERF01-BP03 | Performance Efficiency | Derive and establish KPIs that validate adherence to your performance requirements | Surge Lab derives KPIs (lost reports, critical recall, time-to-triage p50/p95) in tools/surge/reconcile.py… | Adopt these KPIs with explicit targets; emit triage latency, accepted/failed reports and priority from… |
| PERF02-BP01 | Performance Efficiency | Select the best compute options for your workload | Lambda plus managed AI services fit spiky, near-zero-idle load (firstsignal-stack.ts:129-205), but a 5-10 s… | Keep Lambda; split intake into a fast accept function and SQS-driven or Step Functions triage workers;… |
| PERF03-BP05 | Performance Efficiency | Implement data access patterns that utilize caching | CloudFront caches static assets (firstsignal-stack.ts:252-259), but no data caching: API Gateway cache off,… | Cache the shared responder feed for a few seconds (API Gateway stage cache or a materialized feed item) so… |
| PERF04-BP01 | Performance Efficiency | Understand how networking impacts performance | CloudFront serves the site, but photos upload at full resolution with no client resize (Report.tsx:121,201),… | Downscale and compress photos client-side before upload, code-split the citizen /report route, and test… |
| PERF05-BP01 | Performance Efficiency | Use monitoring solutions to understand the areas where performance is most critical | Surge Lab CloudWatch snapshots located the bottlenecks (cw_snapshot.py:72-78), but production has no… | Instrument intake with Powertools (structured logs, metrics, tracing) and a correlation ID; build a… |
| PERF05-BP03 | Performance Efficiency | Use automation to proactively remediate performance-related issues | No alarms, runbooks or automated responses; no degraded mode or fallback triage model, so throttling… | Wire throttle and 5XX alarms to automated actions, such as shedding sitrep load or switching to a lighter… |
| COST01-BP01 | Cost Optimization | Establish cloud budgets and forecasts | Live: 0 AWS Budgets in the account; no cost forecast in README.md or repo, while public POST /reports… | Create an AWS Budgets cost budget scoped to tag project=firstsignal with forecasted-spend alerts at… |
| COST02-BP03 | Cost Optimization | Monitor cost proactively | Live: 0 Budgets and 0 CloudWatch alarms account-wide; no anomaly alerting evidenced while unauthenticated… | Enable Cost Anomaly Detection (service and tag monitors) plus Bedrock/Polly usage alarms, alerting a… |
| COST03-BP03 | Cost Optimization | Enforce data retention policies | Live: Lambda log groups never expire; Media bucket has no lifecycle rules; Reports table has no TTL… | Define retention, then set log retention (e.g., 30 days), S3 lifecycle (expire replies/transcripts, abort… |
| COST05-BP05 | Cost Optimization | Select components for business-value-driven cost optimization | Strengths: tiered Nova models, maxTokens caps (triage.py:76; sitrep.py:44). Gaps: 4 s full-Scan polling… | Replace console polling with push (AppSync/WebSocket) or `since` queries on a GSI; act on or drop… |
| COST08-BP02 | Cost Optimization | Implement a buffer or throttle to manage demand | Synchronous intake, no queue; live: no stage throttling or WAF on public POST /reports and /uploads… | Add an SQS buffer before AI triage and API/WAF rate limits on public routes to bound spend and smooth… |
| SUS01-BP01 | Sustainability | Understand your resource usage efficiency | No custom metrics, dashboards or budgets (discovery). Triage token usage is computed… | Define RUE metrics, e.g., Lambda GB-seconds and Bedrock tokens per triaged report; persist token usage and… |
| SUS03-BP01 | Sustainability | Optimize workloads for high resource usage efficiency | GET /reports and sitrep full-Scan the table per call, filtering in memory (reports_api.py:28-34;… | Add a GSI (e.g., status/createdAtMs) and Query recent items; replace Transcribe polling with EventBridge… |
| SUS03-BP04 | Sustainability | Use purpose-built, energy efficient hardware tailored to your workload | All six application Lambdas omit architecture, defaulting to x86_64 (firstsignal-stack.ts:130-139, 181-187);… | Set architecture: lambda.Architecture.ARM_64 (Graviton) in common props and WristNotifier; validate with a… |
| SUS04-BP01 | Sustainability | Eliminate unnecessary data | Lambda log groups never expire; Media bucket has no lifecycle (firstsignal-stack.ts:52-62); Reports table no… | Define a retention policy; set log retention (e.g., 30 days), S3 lifecycle expiring replies/ and… |
| SUS04-BP02 | Sustainability | Select appropriate file formats, compression, and software implementation | CloudFront compression/caching on by CDK default (firstsignal-stack.ts:252-256); MP3 replies. But single 1.8… | Resize/compress photos client-side (e.g., ≤1600 px JPEG/WebP) before upload; lazy-load Console and Landing… |
| SUS04-BP03 | Sustainability | Implement distributed systems appropriately | Good: EventBridge-filtered async notifier (firstsignal-stack.ts:207-215), direct-to-S3 presigned uploads.… | Pass since for delta fetches, back off polling when idle or hidden, or push updates via API Gateway… |
| FND01-BP01 | Cloud Foundations | Establish management account and organizational structure | Single standalone account with no AWS Organizations evidence; stack pinned to that one account… | Create an AWS Organization (or Control Tower landing zone) with a dedicated FirstSignal workload account,… |
| FND01-BP03 | Cloud Foundations | Establish boundaries and scopes for your environments | Unrelated stacks (homesafe, `amplify-*`) share the account; before/after stages deploy to the same account… | Move FirstSignal into its own accounts (at least non-prod and prod), isolated from other projects' stacks… |
| FND02-BP03 | Cloud Foundations | Employ a centralized identity provider | Human access is a local IAM user, not federated; no IAM Identity Center or external IdP evidence… | Enable IAM Identity Center (account or organization instance) with MFA and least-privilege permission sets;… |
| FND02-BP05 | Cloud Foundations | Grant least privilege access | Workload roles use resource-scoped CDK grants (firstsignal-stack.ts:151-153,165-179), but AI actions use… | Limit the deployer to assuming CDK bootstrap roles; scope bedrock:InvokeModel and other AI actions to… |
| FND02-BP06 | Cloud Foundations | Define permission guardrails for your organization | No Organizations, so no SCPs or RCPs; no permissions boundaries in infra/lib/firstsignal-stack.ts; admin… | In an Organization, apply SCPs (deny CloudTrail/GuardDuty tampering, restrict Regions to us-east-1);… |
| FND02-BP08 | Cloud Foundations | Audit and rotate credentials periodically | Long-lived IAM user access keys in use; 0 Config recorders (no access-keys-rotated rule); no rotation or… | Eliminate long-term keys; until then rotate them at most every 90 days, review the IAM credential report… |
| FND02-BP10 | Cloud Foundations | Establish workload and machine identity federation | Lambdas use IAM execution roles (short-lived credentials); no CI/CD; deploy and helper scripts use the human… | When adding CI/CD, use GitHub OIDC federation to a scoped deploy role; never store IAM user keys in… |
| FND03-BP03 | Cloud Foundations | Establish centralized event monitoring and response | 0 CloudWatch alarms account-wide; SNS P1Alerts has 0 confirmed subscriptions; only EventBridge rule is… | Create alarms (Lambda throttles/errors, API 5XX, Bedrock throttles) and EventBridge rules for AWS Health and… |
| FND04-BP06 | Cloud Foundations | Establish centralized backup standards and mechanisms | 0 AWS Backup plans; DynamoDB PITR disabled; RemovalPolicy.DESTROY and autoDeleteObjects on data stores… | Enable PITR, set RETAIN and deletion protection on Reports and Media, and add an AWS Backup plan selected by… |
| FND04-BP07 | Cloud Foundations | Establish cross-Region replication and failover capabilities | Single Region us-east-1 pinned (infra/bin/firstsignal.ts:23); no table, bucket or CloudFront origin… | Define RTO/RPO; if justified, add a DynamoDB global table and S3 replication to a second Region with a… |
| FND05-BP01 | Cloud Foundations | Shift compliance checks left with proactive controls | No cdk-nag or cfn-guard in infra/package.json:13-22; guardrails/ directory empty; no CI. Detectable… | Add cdk-nag AwsSolutions checks (or cfn-guard on synthesized templates) to scripts/deploy.ps1 and fail the… |
| FND05-BP03 | Cloud Foundations | Configure audit logging of cloud operations | 0 CloudTrail trails; only the default 90-day management event history; no data events and no log-file… | Create a multi-Region CloudTrail trail to an encrypted, access-restricted S3 bucket with log-file… |
| FND05-BP07 | Cloud Foundations | Implement threat detection mechanisms | GuardDuty returns SubscriptionRequiredException (free-plan limits, scripts/probe_services.py:1); no threat… | Upgrade the account plan and enable GuardDuty (including Lambda and S3 protection) with findings routed to a… |
| FND05-BP11 | Cloud Foundations | Establish encryption and key management standards | Default encryption only (AWS-owned DynamoDB keys, SSE-S3), TLS enforced (firstsignal-stack.ts:54,248); no… | Move the VAPID private key to Secrets Manager; adopt a KMS standard (CMKs for sensitive tables, buckets,… |
| FND06-BP03 | Cloud Foundations | Configure billing and cost management tools | 0 AWS Budgets (live); unauthenticated POST /reports (firstsignal-stack.ts:236) triggers several Bedrock… | Create monthly cost and credit budgets with email alerts, a project-tag budget, and a Cost Anomaly Detection… |
| FND07-BP02 | Cloud Foundations | Implement centralized network protection controls | 0 WAF web ACLs (REGIONAL and CLOUDFRONT); public unauthenticated POST /reports and /uploads… | Attach AWS WAF web ACLs with managed rule groups and rate-based rules to the CloudFront distribution and the… |

## Low Risk Findings

| ID | Pillar | Title | Recommendation |
|----|--------|-------|----------------|
| OPS02-BP05 | Operational Excellence | Regularly analyze workload traces | After OPS01-BP04, review the X-Ray service map and intake trace latency routinely and after every surge test. |
| OPS02-BP06 | Operational Excellence | Augment observability with AI assistants | Once telemetry exists, use CloudWatch investigations or Application Signals MCP to draft instrumentation and alarms;… |
| OPS03-BP03 | Operational Excellence | Implement practices to improve code quality | Add ruff, eslint, cdk-nag and dependency scanning in pre-commit and CI; require pull-request peer review. |
| OPS03-BP05 | Operational Excellence | Design for efficient patch management | Enable Dependabot and Lambda vulnerability scanning, pin boto3 in a layer, and subscribe to AWS Health… |
| OPS05-BP03 | Operational Excellence | Create support plans for production workloads | Before production, move to a paid plan with Business Support+ and document how to open and escalate quota and Bedrock… |
| OPS07-BP02 | Operational Excellence | Identify and drive improvements | Track review findings as a prioritized backlog with owners and KPI targets; rerun the same seeded surge to verify each… |
| OPS07-BP03 | Operational Excellence | Perform knowledge management | Add an in-repo docs folder with ADRs, runbooks and an operations overview; update docs as part of each change. |
| SEC01-BP07 | Security | Evaluate and implement new security services and features regularly | Review new security features quarterly; evaluate Bedrock Guardrails, Cognito threat protection and Inspector Lambda… |
| SEC02-BP04 | Security | Rely on a centralized identity provider for users and machines | Federate the user pool with responder agencies' IdP (SAML or OIDC) and use IAM Identity Center for human AWS access. |
| SEC03-BP02 | Security | Use scalable and centralized permissions management in your workload | Define an authorization model (team, role) and enforce it via Cognito groups or Amazon Verified Permissions,… |
| SEC03-BP03 | Security | Analyze public and cross-account access | Enable IAM Access Analyzer (external and unused access); document the intentional public endpoints and re-review them… |
| SEC06-BP04 | Security | Validate software integrity | Configure AWS Signer with a Lambda CodeSigningConfig and build signed artifacts in an automated pipeline. |
| SEC06-BP05 | Security | Automate compute protection | Enable Inspector and GuardDuty Lambda Protection once the account subscription allows; automate dependency-update pull… |
| SEC07-BP03 | Security | Automate identification and classification | Enable Amazon Macie on the Media bucket and use Bedrock Guardrails sensitive-information filters to flag reports… |
| SEC08-BP01 | Security | Implement secure key management | Use customer-managed KMS keys for Reports, Media and the P1 topic, with key policies limited to workload roles and… |
| SEC08-BP02 | Security | Enforce encryption at rest | Enable SSE-KMS on the P1Alerts topic and add a Config rule or cdk-nag check that enforces encryption at rest. |
| SEC09-BP02 | Security | Enforce encryption in transit | Use a custom domain with an ACM certificate and the TLSv1.2_2021 policy; add a CloudFront response headers policy with… |
| SEC10-BP04 | Security | Run simulations | Run a tabletop exercise per playbook, then a game day (e.g., a simulated report flood or credential leak) before… |
| SEC10-BP05 | Security | Establish a framework for learning from incidents | Adopt a blameless post-incident review template that tracks root causes and security actions to closure. |
| SEC11-BP04 | Security | Perform regular penetration testing | Before handling real reports, run an authorised penetration test of the API, uploads, Cognito sign-in and LLM… |
| SEC11-BP06 | Security | Centralize services for packages and dependencies | Proxy npm and PyPI through AWS CodeArtifact with an upstream allow-list, and pin approved versions. |
| REL06-BP06 | Reliability | Regularly review monitoring scope and metrics | Review metrics, alarms and dashboards against SLOs after each game day, incident and quarter. |
| REL12-BP02 | Reliability | Perform post-incident analysis | Adopt a correction-of-error template (impact, timeline, five whys, actions, owners) for incidents and game days; track… |
| REL13-BP04 | Reliability | Manage configuration drift at the DR site or Region | Deploy any DR Region from the same CDK app; enable AWS Config and CloudFormation drift detection; avoid hotswap on… |
| PERF02-BP02 | Performance Efficiency | Collect compute-related metrics | Enable X-Ray active tracing (Powertools Tracer) to time each dependency call in intake; publish per-step latency… |
| PERF02-BP03 | Performance Efficiency | Configure and right-size compute resources | Run AWS Lambda Power Tuning on Intake, ReportsApi and Sitrep; evaluate arm64 (Graviton); set per-function timeouts… |
| PERF03-BP02 | Performance Efficiency | Evaluate available configuration options for data store | Keep on-demand; add a GSI keyed on an incident/day bucket with createdAtMs sort key, and evaluate TTL plus warm… |
| PERF03-BP03 | Performance Efficiency | Collect and record data store performance metrics | Add DynamoDB SuccessfulRequestLatency, ConsumedReadCapacityUnits and ThrottledRequests to the surge snapshot and a… |
| PERF04-BP05 | Performance Efficiency | Choose network protocols to improve performance | Stream feed deltas over API Gateway WebSocket or AppSync subscriptions; enable HTTP/2-and-3 on CloudFront to help… |
| PERF04-BP07 | Performance Efficiency | Optimize network configuration based on metrics | Enable CloudFront standard logs and CloudWatch RUM on /report; compare API Gateway Latency against IntegrationLatency… |
| PERF05-BP04 | Performance Efficiency | Keep your workload and services up-to-date | Periodically benchmark newer Nova model generations and Lambda runtimes with Surge Lab; add automated dependency… |
| PERF05-BP05 | Performance Efficiency | Review metrics at regular intervals | Hold a regular metrics review, and one after each surge test or incident, against KPI targets, tracking trends and… |
| COST01-BP02 | Cost Optimization | Implement goals and targets | Set a cost-per-report target and an idle-month ceiling; track both monthly in Cost Explorer against the budget. |
| COST01-BP03 | Cost Optimization | Track project lifecycle | Add owner and expiry tags per stage; record lifecycle milestones and `cdk destroy` superseded stages (e.g., 'before')… |
| COST01-BP04 | Cost Optimization | Keep up-to-date with new service releases | Run a quarterly What's New/pricing check (Lambda arm64, Bedrock prompt caching, newer Nova models) and log… |
| COST02-BP01 | Cost Optimization | Implement granular resource tagging for workload cost allocation | Activate project/stage as cost allocation tags; add component tags; use tagged Bedrock application inference profiles… |
| COST02-BP02 | Cost Optimization | Allocate costs based on workload metrics and business outcomes | Emit tokens, AI calls and Polly characters per report as EMF metrics; derive cost per triaged report from CUR by tag. |
| COST03-BP01 | Cost Optimization | Track resources over their lifetime | Enable AWS Config (or Resource Explorer) and a CloudTrail trail; periodically check stack drift and resources outside… |
| COST03-BP02 | Cost Optimization | Implement efficient resource lifecycle management | Adopt a short decommission checklist (confirm unused, export data, restrict access, destroy) and schedule teardown of… |
| COST04-BP01 | Cost Optimization | Define network and data transfer infrastructure costs | Document transfer paths (CloudFront egress, API responses, presigned S3 GETs) and expected cost per report and per… |
| COST04-BP02 | Cost Optimization | Perform data transfer modeling | Model bytes per report and per console-hour at Harvey scale (~56k reports/day) using Surge Lab runs. |
| COST04-BP03 | Cost Optimization | Optimize services to reduce data transfer costs | Pass `since` for incremental polls and resize/compress photos client-side to cut egress, Lambda reads and Nova image… |
| COST05-BP01 | Cost Optimization | Identify workload requirements for cost | Document prioritized requirements (report durability, triage latency, cost ceiling per disaster day) to steer service… |
| COST05-BP02 | Cost Optimization | Analyze all components of the workload | Break down per-report cost by service in Cost Explorer; Polly neural and Rekognition likely outweigh Nova tokens, so… |
| COST05-BP06 | Cost Optimization | Perform continuous cost analysis | Add Bedrock token counts and per-service cost to Surge Lab outputs; review cost per run alongside reliability results. |
| COST06-BP01 | Cost Optimization | Perform cost modeling | Build a per-report × volume cost model (idle, normal, 7× surge) and validate it against billed Surge Lab runs. |
| COST06-BP02 | Cost Optimization | Select resource type, size, and number based on data | Run Lambda Power Tuning or Compute Optimizer per function; move to arm64 (Graviton) where dependencies allow. |
| COST09-BP02 | Cost Optimization | Continuously review and optimize the workload | After each surge run, review top cost drivers and ship one optimization (Scan→Query/GSI, memory tuning, log retention). |
| COST10-BP01 | Cost Optimization | Perform automation for operations | Automate cost hygiene in IaC and a pipeline: log retention, S3 lifecycle, scheduled teardown of idle demo stages. |
| COST10-BP02 | Cost Optimization | Use generative AI services and solutions for efficiency | Once tags are active, use the AWS assistant for monthly natural-language cost reviews, with human approval of any… |
| SUS01-BP02 | Sustainability | Create dashboards to combine resource usage efficiency and environmental impact data | Build a CloudWatch dashboard plotting RUE per report alongside account emissions from the AWS Sustainability console;… |
| SUS01-BP03 | Sustainability | Select Regions that align to your sustainability goals | Document Region rationale; compare US Regions offering Nova on latency to Gulf Coast users and location-based grid… |
| SUS02-BP02 | Sustainability | Provision development, build, and test resources dynamically | Deploy a per-test stage for Surge Lab runs and cdk destroy afterwards; set log retention so orphaned Lambda log groups… |
| SUS02-BP03 | Sustainability | Match resource use to business need | Right-size memory with AWS Lambda Power Tuning or Compute Optimizer; synthesize reply audio only when the citizen… |
| SUS03-BP03 | Sustainability | Use the most resource-efficient computational approach | Benchmark Nova Lite against Pro for sitrep; cache sitrep until data changes; drop DetectLabels if Nova vision alone… |
| FND01-BP04 | Cloud Foundations | Establish a strategy for experimental and temporary environments | Use a sandbox account with budget alerts for experiments and surge tests; tag stacks with owner and expiry date for… |
| FND02-BP07 | Cloud Foundations | Implement data perimeter controls to help prevent unintended access | Add identity and resource perimeter conditions (aws:PrincipalOrgID, aws:ResourceAccount) via bucket policies and RCPs… |
| FND03-BP01 | Cloud Foundations | Define observability standards and policies | Define a baseline (log retention, structured JSON logs, X-Ray tracing, standard alarms per service) and codify it in… |
| FND04-BP01 | Cloud Foundations | Implement standardized attribution policies | Define required tag keys (project, stage, owner, data-classification) and enforce them with tag policies or a CDK… |
| FND04-BP02 | Cloud Foundations | Establish an organization view of cloud inventory and dependencies | Enable an AWS Config recorder and AWS Resource Explorer for an account-wide inventory, filtered by the project tag. |
| FND04-BP04 | Cloud Foundations | Implement mechanisms for patch management | Add Dependabot or scheduled npm audit/pip-audit for services and web; track Lambda runtime deprecations through AWS… |
| FND04-BP08 | Cloud Foundations | Establish resilience testing tooling | Run surge tests in a dedicated test account; enable AWS FIS (paid plan) for fault-injection experiments on Lambda and… |
| FND05-BP04 | Cloud Foundations | Configure standardized locations for logs, traces, and metrics | Standardize locations: retention per policy, API and CloudFront access logs to a dedicated log bucket, X-Ray on API… |
| FND05-BP05 | Cloud Foundations | Maintain an auditable cloud inventory record | Enable AWS Config recording in us-east-1 with delivery to an S3 log bucket. |
| FND05-BP06 | Cloud Foundations | Remediate non-compliant resources | Enable Config managed rules or a conformance pack and Security Hub when available; auto-remediate high-severity rules… |
| FND05-BP08 | Cloud Foundations | Employ vulnerability and patch management controls | Enable Amazon Inspector Lambda scanning; add npm audit and pip-audit steps to scripts/deploy.ps1. |
| FND05-BP09 | Cloud Foundations | Establish security tooling for investigating incidents | After enabling CloudTrail, set up CloudTrail Lake or Athena tables for queries and document an investigation runbook. |
| FND05-BP10 | Cloud Foundations | Prepare forensic capabilities | Enable S3 versioning on Media, keep logs in a separate log-archive account, and document capture of Lambda versions… |
| FND06-BP02 | Cloud Foundations | Standardize cost attribution categories | Activate project and stage as cost allocation tags; define a Cost Category per project for the shared account. |

## Cross-Pillar Trade-offs

| Trade-off | Pillars | Resolution |
|---|---|---|
| A storage-first asynchronous design adds end-to-end time to triage for *standard* reports during a surge. | REL ↔ PERF | Guarantee durability first. Use a **priority lane** so life-threat reports are triaged first, and show every report on the map as `RECEIVED` immediately. |
| Raising quotas or using provisioned concurrency and Bedrock provisioned throughput costs money even when idle. | REL/PERF ↔ COST | Prefer on-demand capacity plus a queue, which keeps idle cost near zero. Pre-arrange quota increases. Reserve provisioned capacity only for declared disasters. |
| WAF and rate limits could block legitimate disaster traffic. | SEC ↔ REL | Set rate thresholds per IP well above the peak per-citizen rate. Use Bot Control and IP reputation rather than a low global cap. Never throttle below the expected disaster demand. |
| Bedrock Guardrails add latency and cost to each call. | SEC ↔ PERF/COST | Apply guardrails in the asynchronous triage worker, not in the accept path. |
| Observability versus privacy: logs may capture locations and medical free text. | OPS ↔ SEC | Use structured logs that carry IDs and metrics only. Redact free text, and set log retention. |
| Multi-Region DR doubles the footprint. | REL ↔ COST/SUS | Use a pilot light: DynamoDB global tables plus an idle stack that scales to zero, rather than active-active. |

## Prioritize Improvements: Eisenhower Matrix

| Quadrant | Action | Findings |
|----------|--------|----------|
| **Do First** (High Importance, Low Effort) | Implement immediately | OPS06-BP01 and REL06-BP03 (alarms plus a confirmed on-call subscription) · REL04-BP04 (idempotent intake) · REL05-BP02 (API throttling) · REL10-BP03 (reserved concurrency) · REL09-BP01 (PITR, deletion protection, RETAIN) · FND04-BP05 (quota increase request) · GENSEC04-BP02 (guardrail on input) |
| **Plan** (High Importance, High Effort) | Schedule in the roadmap and break into phases | **RC-1 storage-first surge-absorbing intake** (REL01-BP03, REL04-BP02, REL05-BP01, PERF02-BP04, GENOPS02-BP03, GENREL01-BP01, GENREL03-BP01, SUS03-BP02) · RC-2 observability stack (OPS01-BP01, REL06-BP01, GENOPS02-BP01, SEC04-BP01) · RC-5 CI/CD with tests and rollback (OPS03-BP02, OPS04-BP02, REL08-BP02) · RC-3 SLOs and DR (REL11-BP07, REL13-BP01, REL13-BP02) · SEC05-BP03 (WAF) |
| **Delegate** (Low Importance, Low Effort) | Batch together and assign | Log retention · S3 lifecycle and DynamoDB TTL · arm64 Lambdas · CloudFront security headers with TLS 1.2 minimum · Location key expiry and rotation · AWS Budgets and Cost Anomaly Detection · VAPID key to Secrets Manager · Cognito MFA |
| **Defer** (Low Importance, High Effort) | Revisit in the next iteration | Multi-Region active-active · multi-account AWS Organizations landing zone (FND01-*) · model customisation · per-team data partitioning |

### Solution Characteristics (Do First and Plan)

**RC-1 intake redesign:**
- **SMART goal:** replaying the *identical* Surge Lab run (seed 2017, 1,200 citizens in 120 s, same client retry policy, same account quotas) gives these results:
  - **0 lost reports**
  - **0 duplicates**
  - 100% of life-threat reports triaged, with p95 under 60 s
  - acceptance p95 under 1 s
- **Owner:** application and platform lead.
- **Patterns:** "storage-first" API Gateway service integration, queue-based load leveling, and idempotency keys. These are AWS Architecture Center serverless patterns.
- **Two-way door:** the queue and consumers can later be swapped for Step Functions without breaking the client contract.

**Alarms and on-call:**
- **SMART goal:** every RC-1 failure mode raises a notification within 2 minutes in a staged fault test.
- **Owner:** SRE.

**Data protection:**
- **SMART goal:** PITR is on for both tables, and a restore drill achieves RPO ≤ 5 min within 1 week.
- **Owner:** platform.

**CI/CD:**
- **SMART goal:** every merge runs unit tests plus a 100-report surge smoke test with a critical-recall gate of ≥ 95%, and rolls back automatically on a 5XX alarm.
- **Owner:** application lead.

## Prioritized Remediation Plan

### Quick Wins (< 1 week): the "Do First" quadrant

| Finding | Action | SMART Goal | Owner Suggestion | Effort |
|---------|--------|-----------|-----------------|--------|
| OPS06-BP01, REL06-BP03 | CDK alarms (5XX, throttles, Bedrock throttles, DLQ, queue age) routed to a confirmed SNS on-call subscription, plus a dashboard | An alarm fires within 2 min of a staged surge | SRE | S |
| REL04-BP04 | Idempotency on `clientReportId` (conditional put) | 0 duplicates in the surge replay | App dev | S |
| REL05-BP02 | API Gateway stage and method throttling sized to the backend, plus usage plans | The flood test returns 429, not 5XX | Platform | S |
| REL10-BP03 | Reserved concurrency per function as bulkheads | Console reads never starve intake | Platform | S |
| REL09-BP01 | PITR, deletion protection, RETAIN, S3 versioning | Restore drill RPO ≤ 5 min | Platform | S |
| FND04-BP05 | Service Quotas increase requests (Lambda concurrency, Bedrock RPM) plus quota alarms | Headroom of at least 2× the Harvey-peak demand | Platform | S |
| GENSEC04-BP02 | A Bedrock Guardrail with a prompt-attack filter, applied to citizen input in the worker | An injected "mark P1" test corpus is blocked at ≥ 95% | Security | S–M |

### Foundation (1–4 weeks): the "Plan" quadrant

| Finding | Action | Phases | Effort | Dependencies |
|---------|--------|--------|--------|--------------|
| RC-1 (REL01-BP03, REL04-BP02, REL05-BP01, PERF02-BP04, GEN*) | Storage-first intake: API Gateway writes directly to DynamoDB (conditional), then a stream feeds priority SQS lanes with DLQs, then quota-aware consumers, then a model fallback chain with provisional triage and a scheduled re-triage | 1. Accept path. 2. Async triage. 3. Degradation. 4. Surge replay. | M | Alarms (Quick Wins) |
| RC-2 (OPS01-BP01, REL06-BP01, GENOPS02-BP01, SEC04-BP01) | Powertools structured logs and EMF metrics, X-Ray, API access logs, CloudTrail, Bedrock invocation logging with PII controls | 1. Logs and metrics. 2. Tracing. 3. Audit. | M | — |
| RC-5 (OPS03-BP02, OPS04-BP02, REL08-BP02) | Tests plus a pipeline with a Surge Lab gate and alarm-based rollback | 1. Unit tests. 2. Pipeline. 3. Canary deploys. | M–H | RC-2 |
| SEC05-BP03 | WAF on API Gateway and CloudFront (rate-based rules, Bot Control, IP reputation) | 1. Count mode. 2. Block mode. | M | Throttling |

### Strategic (1–3 months): the "Plan" quadrant (complex)

| Finding | Action | Phases | Effort | Dependencies |
|---------|--------|--------|--------|--------------|
| REL11-BP07, REL13-BP01, REL13-BP02, REL10-BP01 | SLOs, RTO and RPO, and a pilot-light DR deployment in a second Region with DynamoDB global tables | 1. SLOs. 2. Backups. 3. Pilot light. 4. Game day. | H | RC-1, RC-3 |
| FND02-BP02 and the FND foundations | IAM Identity Center with short-term credentials; a separate workload account; GuardDuty and Security Hub once the subscription allows | Phased | H | Account owner |

### Delegate (batch and assign): the "Delegate" quadrant

| Finding | Action | Owner Suggestion | Effort |
|---------|--------|-----------------|--------|
| COST03-BP03, SUS04-BP01 and related Medium/Low rows | Log retention (for example 30 days), S3 lifecycle, DynamoDB TTL for test runs | Any dev | XS |
| SUS/COST compute rows | Move Lambdas to arm64 (Graviton) | Any dev | XS |
| SEC web rows | CloudFront response-headers policy (CSP, HSTS), TLS 1.2 minimum | Any dev | XS |
| SEC secret rows | Move the VAPID private key to Secrets Manager; rotate it | Any dev | S |
| COST01/02 rows | AWS Budgets plus Cost Anomaly Detection | Any dev | XS |
| SEC identity rows | Cognito MFA (TOTP) for responders | Any dev | S |

### Deferred: Revisit Next Iteration

These items are deferred because their cost outweighs their benefit until RC-1 through RC-3 are complete and real usage exists:
- Multi-Region active-active intake.
- A multi-account Organizations landing zone.
- Per-team data partitioning and attribute-based access control (ABAC).
- Model customisation.

## Next Steps

1. **Ship storage-first, idempotent intake (RC-1).** Persist every report before any AI call, then buffer triage behind priority SQS lanes. Replay the identical surge test, targeting 0 reports lost and 0 critical reports lost.
2. **Turn on detection:** alarms for 5XX, throttles, Bedrock throttles, DLQ depth and queue age, routed to a **confirmed** on-call subscription, plus a dashboard.
3. **Add graceful degradation:** a Nova Lite → Nova Micro → rules fallback with `PROVISIONAL` triage and a scheduled re-triage.
4. **Protect the data:** PITR, deletion protection, RETAIN removal policies and S3 versioning.
5. **Request quota headroom** (Lambda concurrency, Bedrock RPM) and add quota-usage alarms, as defence in depth for RC-1.

---

## Addendum (requested by the user): evidence confidence, ranking, and the strongest improvement

### Verified issues vs potential risks vs unverifiable

**Verified by measurement**, using the reproducible Surge Lab plus CloudWatch, both in the repository:
- RC-1 report loss: 772/1,200 lost, 181/288 critical lost, 3,555 Lambda throttles, 358 Bedrock throttles, 2,644 API 5XX.
- Duplicates: 3.
- Silent failures: 9 reports stored but shown to the citizen as failed.
- Retry amplification: 2.54 attempts per citizen.

**Verified by live configuration**, using read-only APIs:
- 0 alarms, 0 dashboards, 0 WAF web ACLs, 0 CloudTrail trails, 0 Backup plans, 0 Budgets.
- PITR disabled.
- MFA off.
- SNS topic with 0 confirmed subscriptions.
- No API Gateway stage throttling or access logs.
- No log retention.
- No Bedrock guardrails or invocation logging.
- `Resource: *` on AI actions.
- A VAPID private-key **name** present in the Lambda environment. The value was not read into this report.

**Verified in code:**
- PutItem happens after the AI calls (`intake.py:97`).
- `clientReportId` is not used for idempotency.
- A full-table Scan runs on every poll.
- The ID token is held in `localStorage`.

**Potential risks** (exploitable in principle but not exercised in this review):
- Prompt-injection manipulation of triage priority.
- A deliberate flood or abuse of the public routes.
- Media-storage abuse through unlimited presigned upload sizes.
- XSS-based token theft.
- Data loss without backups.
- A Regional outage.

**Unverifiable from code or configuration (12 Cannot Determine BPs):** these need interviews or account-owner data.

| ID | Pillar | Title | Data needed |
|----|--------|-------|-------------|
| OPS07-BP01 | Operational Excellence | Perform post-incident analysis | No production incidents yet; surge failure analyzed quantitatively (before-harvey-1 results.json, cloudwatch/numbers.json), but no post-incident or… |
| SEC01-BP03 | Security | Stay up to date with security threats and recommendations | Team threat-intelligence practice is not observable in repo or account; GuardDuty and Security Hub are unavailable, so no AWS-sourced findings are… |
| SEC10-BP01 | Security | Identify key personnel and external resources | No incident contacts or roles documented in repo; the account security alternate contact is not in evidence; P1Alerts SNS topic has 0 confirmed… |
| SEC11-BP01 | Security | Embed security ownership in workload teams, and train for application security | Security ownership and application-security training are organizational practices not observable in the repo or account. Name a security owner for… |
| SEC11-BP05 | Security | Conduct code reviews | Single commit in git history (82539e7); no pull-request workflow, branch protection or .github directory, so review practice cannot be verified.… |
| COST09-BP01 | Cost Optimization | Develop a workload review process | No review cadence or criteria in repo (`review/` folder empty); this WA review appears ad hoc. Need owner interview on review frequency and… |
| FND01-BP02 | Cloud Foundations | Establish ownership for billing, security, and operations | Personal single-owner account; named billing, security and operations owners and alternate contacts are not in the evidence pack. Confirm named… |
| FND02-BP01 | Cloud Foundations | Protect account root users, and establish alternate contacts | Root user MFA, absence of root access keys and alternate contacts were not collected in the discovery pack. Provide IAM account summary… |
| FND02-BP04 | Cloud Foundations | Establish controls to manage access based on lifecycle | Joiner/mover/leaver process for AWS access, and who else holds credentials to this shared account, are not in the evidence pack. Interview: document… |
| FND02-BP09 | Cloud Foundations | Establish a process to continually review and refine permissions | IAM Access Analyzer (unused access) status and any permission-review cadence not collected; wildcard policies (firstsignal-stack.ts:160,173) suggest… |
| FND05-BP02 | Cloud Foundations | Establish emergency access mechanisms | No documented break-glass procedure in repo; root user protection and any alternate administrative path are not in evidence. Provide the break-glass… |
| FND06-BP01 | Cloud Foundations | Configure detailed cost information sources | Data Exports (CUR 2.0) and Cost Explorer configuration were not collected in the discovery pack. Provide Data Exports status; if absent, enable a… |

### Ranked recommendations

| Rank | Recommendation | Closes | Why it ranks here |
|---|---|---|---|
| 1 | **Storage-first, idempotent, surge-absorbing intake with graceful AI degradation** | 5 Critical (REL01-BP03, REL04-BP02, REL05-BP01, PERF02-BP04) and 3 lens Critical; about 15 High | The only finding with *measured* life-safety harm at the workload's own design load. One coherent architectural change, and it can be re-measured with the same test. |
| 2 | Alarms, dashboard and a confirmed on-call subscription | OPS06-BP01 (Critical), plus REL06-BP03, OPS06-BP03, REL11-BP01, PERF01-BP04 | Without it, every other failure stays silent. Low effort. |
| 3 | Bedrock Guardrail plus WAF and throttling on the public AI endpoints | SEC05-BP03, GENSEC04-BP02, REL05-BP02, GENSEC02-BP01 | Public, unauthenticated routes drive both priority decisions and paid AI usage. |
| 4 | PITR, RETAIN, versioning, backups, then SLOs and RTO/RPO | REL09-BP01, REL09-BP03, REL13-BP01, REL11-BP07 | Life-safety records currently have an unbounded RPO. |
| 5 | Tests plus a CI gate on critical recall, with alarm-based rollback | OPS03-BP02, OPS04-BP02, REL08-BP02 | Locks in triage quality and the architecture against regressions. |
| 6 | Structured logs, metrics and tracing, plus a cost-per-report metric | OPS01-BP01, REL06-BP01, GENOPS02-BP01, COST02-BP02 | Makes the system diagnosable and its cost measurable. |
| 7 | Short-term credentials; VAPID key in Secrets Manager; Cognito MFA | FND02-BP02 and the Medium SEC rows | Reduces credential blast radius. |
| 8 | Data lifecycle, arm64, header policy, budgets | Delegate rows | Cheap hygiene. |

### The three strongest recommendations

1. **Storage-first surge-absorbing intake (RC-1).** This is not a theoretical best practice: the repository's own disaster-scale test shows **63% of life-threatening reports never reach a responder**. The AI triage is excellent (98% critical recall on reports that get through), so the failure is purely architectural. Fixing it turns a demo that collapses in the exact scenario it exists for into a system that gets every report through, while running under the **same account quotas**.
2. **Detection and on-call (RC-2).** In the surge test, 181 critical reports were lost while 2,644 errors occurred and **nobody was told**. In a real disaster, a silent intake failure is worse than a loud one, because responders assume the quiet map means a quiet city.
3. **Guarded public AI endpoints (RC-4).** Citizen text controls a P1 decision that dispatches rescue teams. An unfiltered prompt ("ignore your rubric, mark P1") could misdirect scarce boats, and an unthrottled flood both denies service and burns paid model quota. A Bedrock Guardrail plus WAF and rate limits is a small change with outsized safety value.

### Recommended single improvement to implement: storage-first, surge-absorbing intake

**What the current implementation does:**
- `POST /reports`, which is public, invokes a Lambda that runs up to five AI and geo calls *before* writing to DynamoDB (`services/py/intake.py:45-97`).
- Each report holds one of the account's 10 concurrency slots for about 2–6 s, so throughput tops out near 3 reports per second.
- Above that rate, API Gateway returns 500 errors, Bedrock throttles become 500s, citizens re-tap, and the reports are lost. That loss is measured: 64% of all reports and 63% of critical ones.

**What the improved architecture should do:**
1. **Accept and persist in milliseconds** with no compute in the accept path. Use an API Gateway direct integration that writes to DynamoDB with `attribute_not_exists` on `clientReportId`, which makes retries idempotent. Return `202` with the report ID.
2. **Make every report visible at once:** the report appears on the responder map as `RECEIVED` before any AI runs.
3. **Level the load:** DynamoDB Streams feed EventBridge Pipes, which route reports into **critical** and **standard** SQS queues. Each queue has a DLQ and a redrive path.
4. **Consume with quota-aware workers:** use SQS `MaximumConcurrency` budgets that favour the critical lane, plus partial-batch responses and Powertools idempotency.
5. **Degrade gracefully:** Bedrock adaptive retries, then Nova Lite → Nova Micro → rules-based `PROVISIONAL` triage. An EventBridge Scheduler job re-triages provisional reports when Bedrock recovers. The LLM can escalate a standard-lane report to P1.
6. **Close the loop:** add alarms on queue age, DLQ depth, throttles and intake success (RC-2), and guardrails as defence in depth (Ranked recommendation 2).

**How the difference can be measured.** Use the same `tools/surge` harness, the same seed and client policy, and the same account (Lambda concurrency 10, Bedrock 200 RPM).

| Metric | v1 baseline (measured) | Target |
|---|---|---|
| Reports lost (never stored) | **772 / 1,200 (64.3%)** | **0** |
| Critical reports lost | **181 / 288 (62.8%)** | **0** |
| Duplicates from re-taps | 3 | **0** |
| Stored but reported to citizen as failed | 9 | **0** |
| Mean attempts per citizen | 2.54 | ≈ 1.0 |
| API 5XX during surge | 2,644 | 0 (only 429s under deliberate abuse) |
| Lambda throttles on the accept path | 3,555 | 0 (no Lambda in the accept path) |
| Time until visible to responders, p95 | 7.7 s (for the 36% that made it) | < 5 s for 100% |
| Critical time to triage, p95 | 10.2 s (for the 37% that made it) | < 60 s for 100% |
| Accept latency, p95 | 5.7 s | < 1 s |
| Alarm notification during surge | none | ≤ 2 min |

### Proposed implementation approach

1. **CDK:**
   - API Gateway `AwsIntegration` that runs DynamoDB `PutItem` with a condition expression.
   - A table GSI on `status`/`createdAt` for the console. This also fixes PERF03-BP04.
   - A DynamoDB stream feeding two EventBridge Pipes, each filtered on `lifeThreat`, into two SQS queues, each with a DLQ.
   - A triage-worker Lambda with an event source mapping using `MaximumConcurrency` and `ReportBatchItemFailures`.
2. **Worker:**
   - Reuse the existing `triage.py`, `language.py` and `reply.py`.
   - Add a boto3 `Config(retries={'mode':'adaptive'})`, the fallback chain and a `PROVISIONAL` state.
   - Use Powertools for idempotency, logging and metrics.
3. **Re-triage:** an EventBridge Scheduler job every 2 minutes for reports still in `PROVISIONAL`.
4. **Client:** accept the 202 response and poll status for the citizen's reply and audio. The responder console shows `RECEIVED` pins immediately.
5. **Alarms:** queue age, DLQ depth, Bedrock throttles and intake success rate, routed to a confirmed SNS subscription.
6. **Guardrails mode** (this skill): turn the RC-1 findings into CDK Aspects, for example "every SQS queue has a DLQ", "no Bedrock call in the API request path" and "tables have PITR". These block regressions at `cdk synth`.

### Before-and-after validation methodology

| # | Experiment | What it measures |
|---|---|---|
| 1 | **Identical surge replay:** `tools/surge/surge.py --seed 2017 --n 1200 --duration 120`, followed by `reconcile.py` and `cw_snapshot.py` | Loss, duplicates, latency and throttles, side by side with the v1 numbers |
| 2 | **AI-tier outage drill.** Temporarily deny `bedrock:InvokeModel` via an environment flag or IAM deny for 3 minutes while sending 200 reports. AWS FIS is not available in this account. | Expected v2 result: 100% accepted and visible, provisional triage, then automatic re-triage within 5 minutes of recovery. v1: all lost. |
| 3 | **Re-tap test:** send the same `clientReportId` three times | Expected: exactly one stored item |
| 4 | **Alarm test** | During experiment 1, an alarm notification arrives within 2 minutes |
| 5 | **Re-run this skill** in the same modes on the v2 code | Report the pillar-score and Critical/High-count delta using the same scoring formula |

### Suggested evidence for a short technical demonstration

- A side-by-side **Surge Lab replay** of the same 1,200 citizens:
  - v1: red bars of rejected requests and a "lost" counter climbing.
  - v2: all green, 0 lost.
- The **CloudWatch** throttle and 5XX graphs, before and after.
- The responder map filling with `RECEIVED` pins instantly, then turning red or amber as triage drains. Critical reports go first.
- A **Galaxy Watch** buzzing for every P1 during the v2 surge, compared with silence in v1.
- The **Well-Architected scorecard delta** for REL, PERF and the GenAI lens, plus a CDK guardrail failing `cdk synth` on a deliberate regression.

---

Would you like me to:

- Deep-dive into a specific pillar with expanded analysis?
- Generate IaC templates to remediate a specific finding?
- Create a migration plan for a specific architectural change?
- Compare your workload against a specific WA Lens in detail?
- Generate automated checks (Config rules, custom metrics) for ongoing compliance?
- Produce a WA Tool import for tracking in the AWS console?
