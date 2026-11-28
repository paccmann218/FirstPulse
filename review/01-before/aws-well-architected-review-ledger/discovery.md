# Discovery pack: FirstSignal (Well-Architected review run 01)

Repo root: `D:\Desktop\Andrea\agentreview` (git commit tagged `v1.0-before-review`). Read-only review: do not modify any file.

Live inventory comes from the deployed CloudFormation stack `FirstSignal-Before`. It was read with read-only describe calls in account 889081505556, us-east-1, on 2026-11-28. Other stacks in the account are out of scope.

## Workload

- **What it is:** FirstSignal is a web app for AI-triaged disaster distress reporting.
  - Citizens submit reports with text, an optional photo and GPS location. The report can be in any language, and there is a "someone is trapped or injured" toggle.
  - The backend triages each report with Amazon Bedrock (Amazon Nova), geocodes it, routes it to a rescue team's geofenced zone, alerts that team's devices with a Web Push (mirrored to a Samsung watch), and replies to the citizen in their language.
  - Responders use a console behind Cognito that shows a live map, a priority feed, and an AI situation report.
- **Business criticality:** CRITICAL by intended use. It is a life-safety intake system during disasters. The current deployment is a prototype/demo with synthetic data and a single stage.
- **Stage / environments:**
  - One deployed stack `FirstSignal-Before`, stage "before", in us-east-1 only.
  - There is no separate dev, test or prod account, and no multi-Region deployment.
- **Expected load profile:** traffic spikes sharply in a disaster.
  - Real-world reference: Houston 911 received about 56,000 calls in roughly 24h during Hurricane Harvey, against about 8,000 normally (about 7×).
  - Load is near zero at all other times.

## Infrastructure (CDK TypeScript, `infra/lib/firstsignal-stack.ts`)

| Resource | Lines | Config facts |
|---|---|---|
| DynamoDB `Reports` | 39-43 | PK `reportId`, PAY_PER_REQUEST, RemovalPolicy.DESTROY. No GSI, no TTL, no stream. Live: PITR **DISABLED**, deletion protection **off**, SSE = AWS-owned default. |
| DynamoDB `PushSubscriptions` | 45-50 | PK `team`, SK `endpoint`, on-demand, DESTROY. Live: PITR DISABLED. |
| S3 `Media` (photos, voice, replies) | 52-62 | BLOCK_ALL public access, enforceSSL, CORS allowedOrigins `*` (PUT, GET), DESTROY + autoDeleteObjects. Live: SSE-S3 (AES256), versioning never enabled, no access logging, no lifecycle rules. |
| SNS `P1Alerts` | 65-66 | Email subscription only if `alertEmail` context is given. Live: no KMS, **0 confirmed subscriptions**. |
| Location GeofenceCollection `TeamZones` + custom resource BatchPutGeofence | 69-89 | 6 team polygons from `scenario/teams.json`. |
| Location API key `MapKey` | 91-113 | `noExpiry: true`; restricted to geo-maps:GetTile/GetStaticMap. Key value is read by a custom resource and published in the public `config.json`. |
| Cognito UserPool `Responders` | 116-126 | selfSignUp off, email sign-in, client authFlows `userPassword` (USER_PASSWORD_AUTH), no secret, ID token 8 h. Live: **MFA OFF**, deletion protection INACTIVE, tier ESSENTIALS (no threat protection), password policy min 8 with all character classes, token revocation on. |
| Lambda common props | 129-139 | python3.13, 1024 MB, timeout 29 s, x86_64, no tracing, no reserved concurrency, no DLQ. |
| Lambda `Intake` | 141-162 | Env TRIAGE_MODEL=`us.amazon.nova-lite-v1:0`. IAM statement with resource `*` for bedrock:InvokeModel, comprehend, translate, rekognition, polly, transcribe, geo-places (154-161). geo:BatchEvaluateGeofences scoped to the collection (162). |
| Lambda `ReportsApi` | 164-166 | |
| Lambda `Uploads` | 168-169 | 256 MB |
| Lambda `Sitrep` | 171-173 | bedrock:InvokeModel on `*` |
| Lambda `PushSubscribe` | 175-179 | |
| Lambda `WristNotifier` (Node 22, esbuild) | 181-205 | **Env VAPID_PRIVATE_KEY at line 199 is a plaintext secret in Lambda configuration (value redacted).** The source of the value is the untracked file `infra/.vapid.json`, which is git-ignored and read at `infra/bin/firstsignal.ts:12-15`. |
| EventBridge Rule `GeofenceEnter` → WristNotifier | 207-215 | Live: target has no RetryPolicy and no DLQ (defaults apply). |
| API Gateway RestApi | 218-243 | Stage `prod`. CORS ALL_ORIGINS (222). DEFAULT_4XX/5XX gateway responses carry CORS (227-231). Cognito authorizer on GET/PATCH /reports, POST /sitrep, POST /push/subscribe. **POST /reports (236) and POST /uploads (241) are public and unauthenticated.** Live: no stage method throttling settings (account default 10000 rps / 5000 burst), no access logs, no X-Ray tracing, no WAF, no cache. |
| S3 `Site` + CloudFront `Web` (OAC) | 246-259 | REDIRECT_TO_HTTPS, SPA error responses. Live: no WAF, no access logging, default *.cloudfront.net certificate with MinimumProtocolVersion TLSv1, **no response headers policy** (no CSP/HSTS), PriceClass_All, no origin failover group. |
| BucketDeployment `DeployWeb` | 263-280 | Writes `config.json` (API URL, pool IDs, map key, VAPID public key, team polygons). |
| Stack env pin | `infra/bin/firstsignal.ts:23` | Account and Region pinned; tags project and stage (26-27). |

Account-level live facts (account 889081505556):
- **Lambda account concurrency limit is 10**, with UnreservedConcurrentExecutions 10. Every function shares it.
- Bedrock quotas are 200 RPM cross-Region for Nova Lite, 200 RPM for Nova Micro and 25 RPM for Nova Pro.
- Bedrock has **0 guardrails** and model invocation logging is **disabled**.
- CloudWatch has **0 alarms** (account-wide) and 0 dashboards.
- All Lambda log groups have **no retention** (never expire) and no KMS.
- There are **0 WAF web ACLs**, in either the REGIONAL or the CLOUDFRONT scope.
- There are **0 CloudTrail trails**. Only the default 90-day event history exists.
- GuardDuty and Security Hub return SubscriptionRequiredException, so they are not enabled or available. There is **0 AWS Config recorders**, **0 AWS Backup plans** and **0 AWS Budgets**.
- Comprehend, Translate, Transcribe and FIS return SubscriptionRequiredException in this account. The code handles that by falling back to Nova Micro.
- The stack is deployed by hand with `scripts/deploy.ps1`. That script runs `scripts/assert-naomi.ps1`, which checks the account ID, then builds the web app and runs `cdk deploy`. There is **no CI/CD pipeline** (no `.github`, no CodePipeline), **no automated tests** (no test files) and **no staging environment**.

## Application code

### `services/py/intake.py`: the synchronous request path for POST /reports

All of the steps below run inside one API request, in a Lambda with a 29 s timeout behind API Gateway, which also has a 29 s integration limit.

- Request handling:
  - Parsing and validation happen at 29-40.
  - Text is truncated to 2000 characters (37).
- Optional server transcription with Transcribe, polling every 1 s in a `while True` loop (151-180).
- `understand()` performs language detection and translation: Comprehend plus Translate, falling back to **Bedrock Nova Micro** (`services/py/language.py:30-55`). A second Nova Micro call localises the reply (`language.py:58-79`).
- Rekognition calls (54-60):
  - DetectLabels and DetectModerationLabels run on the S3 photo.
  - The moderation labels are **stored but not acted upon**: there is no rejection or flag.
  - The image bytes are then sent to Nova.
- Reverse geocoding uses geo-places, and any exception is swallowed (137-145).
- `triage_report()` calls Bedrock Converse on Nova Lite with a forced tool call and temperature 0 (`services/py/triage.py:71-77`).
  - Citizen free text is inserted directly into the user message, with **no Bedrock Guardrail and no prompt-attack filtering**.
  - Output is normalised and enum-checked (`triage.py:91-113`).
  - The system prompt holds the priority rubric (`triage.py:16-33`).
- **DynamoDB PutItem happens only after all the AI calls succeed (97).** Any failure before line 97 means the report is never persisted.
- `clientReportId` is stored (71) but **not used for idempotency**. Every request gets a new server-generated `reportId` (36), so retries create duplicates.
- `location.batch_evaluate_geofences` (100-104) emits EventBridge ENTER events, which route the report to the WristNotifier asynchronously.
- SNS publish for P1 (107-111).
- Reply translation plus Polly synthesis to S3, then a presigned URL (113-121). The reply guidance text is static and vetted (`services/py/reply.py:12-25`).
- Error handling:
  - **There is no try/except around the AI calls.** An unhandled exception becomes an HTTP 500.
  - There is **no retry or backoff configuration** on the boto3 clients (default botocore legacy retries).
  - There is no fallback model for triage and no degraded mode.

### Other services

- `services/py/reports_api.py`:
  - GET /reports does a **full table Scan, paginated in memory** on every call (24-38), and the console polls it every 4 s (`web/src/pages/Console.tsx:18,117`).
  - GET /reports/{id} generates presigned URLs valid for 3600 s (`services/py/common.py:68-71`).
  - PATCH validates the status against an allowlist and records the responder's email from Cognito claims (54-64). There is **no per-team authorization**: any signed-in responder can read and update every report.
- `services/py/sitrep.py`: a full Scan, then the latest 120 reports are sent to Nova Pro (22-46), with a disclaimer shown in the UI.
- `services/py/uploads.py`: a presigned PUT valid for 600 s, with the content type checked against an allowlist (8-24). It is **public and unauthenticated**, and there is **no object size limit** in the presigned URL.
- `services/py/push_subscribe.py`: validates the team ID and subscription shape (12-27).
- `services/py/common.py`: CORS `*` (18-22), a ULID-style ID, Decimal conversion and presign helpers.
- `services/notifier/index.mjs`: a geofence ENTER event leads to a DynamoDB GetItem, an assignment update, and a Query of subscriptions for the team plus "all". It then sends web-push with TTL 600 and urgency high, deletes the subscription on a 404 or 410 response, and only logs other failures (`index.mjs:20-75`). There is no DLQ.
- Logging: plain-text `print` and `console.error` statements only. There is **no structured logging, no custom metrics, no tracing and no correlation IDs**.

### Web app (`web/`, React + Vite, served from CloudFront)

- `web/src/lib/api.ts`:
  - The Cognito **ID token is kept in localStorage** (72-118).
  - Sign-in uses USER_PASSWORD_AUTH directly against cognito-idp (99-120).
  - fetch has **no client-side retry**.
- `web/src/pages/Report.tsx`: `clientReportId` is a UUID generated once per form (44, 131). Hold-to-send UX. The citizen sees a generic error if the request fails, and the report is lost unless they re-tap.
- `web/src/pages/Console.tsx`: polls every 4 s (18, 117). There is no WebSocket or push to the console.
- `web/index.html`: there is no Content-Security-Policy meta tag, and CloudFront has no response-headers policy.

## Runtime evidence in the repo (measured, from the Surge Lab tooling at `tools/surge/`)

### Normal load (`evidence/before/surge/seed-baseline`, `smoke-1`)

- 45 of 45 and 15 of 15 reports were accepted.
- p50 latency was about 2-3 s and p95 about 3-4 s.
- 100% of critical reports were classified P1 or P2.

### Disaster-scale surge (`evidence/before/surge/before-harvey-1/results.json`)

The run sent 1,200 synthetic citizens in 120 s, peaking at about 14 new citizens per second. Clients use a 10 s timeout and up to 2 re-taps.

| Metric | Result |
|---|---|
| Requests sent (including re-taps) | 3,050 |
| HTTP outcomes | 419 × 200, 2,608 × 500, 6 × 502, 17 timeouts |
| **Reports lost** | **772 of 1,200 (64%)** |
| **Critical reports lost** | **181 of 288 (63%)** |
| Duplicates | 3 |
| Stored but reported to the citizen as failed | 9 |
| Mean attempts per citizen | 2.54 |
| Critical recall on reports that were stored | 98.1% P1/P2 |
| Time to triage, critical p50 / p95 | 5.8 s / 10.2 s |

CloudWatch numbers for the same window (`evidence/before/surge/before-harvey-1/cloudwatch/numbers.json` plus PNGs):

| Metric | Value |
|---|---|
| Lambda invocations (all functions) | 873 |
| **Lambda throttles** | **3,555** |
| Max concurrent executions | 10, which equals the account limit |
| API requests | 3,171 |
| **API 5XX** | **2,644** |
| Bedrock invocations | 1,078 |
| **Bedrock throttles** | **358** |

Conclusion from the evidence: AI quality is good, but the synchronous coupled intake loses most reports under surge load. Lambda concurrency and Bedrock RPM quotas are hard limits that the architecture does not absorb.

## Data classification

Reports contain:
- precise GPS location
- free-text descriptions of medical and personal circumstances
- optional contact details, photos and voice

That is personal and sensitive data, and potentially health data. There is no data classification document, no retention policy, and no PII redaction before data reaches the LLM or the logs.
