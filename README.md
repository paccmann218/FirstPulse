# FirstSignal

**Distress reporting for when 911 lines jam. It gets reports through the surge that the disaster itself creates, and AI triages them.**

During Hurricane Harvey, Houston 911 got more than 56,000 calls in about a day. A normal day is about 8,000. Some people waited up to 72 hours for rescue. FirstSignal lets anyone report an emergency from any phone:
- in any language
- by text, voice or photo
- with no app and no account

Here's what happens to each report:
1. It is **stored the moment it arrives**.
2. **Amazon Bedrock (Amazon Nova)** triages it, with life-threatening reports first.
3. It lands on a responder map.
4. The phone and **Samsung Galaxy Watch** of the rescue team whose geofenced zone it falls in buzz.

> Demo system with synthetic data. Not an emergency service. In an emergency, call 911.

**Live demo:**
- v2: https://d2csrya57cfbvt.cloudfront.net
- v1, kept for comparison: https://dc2uyhrim2x4.cloudfront.net
- Responder console: https://d2csrya57cfbvt.cloudfront.net/console. Press **Use demo login** to sign in as a demo responder.

The demo login is optional. When `infra/.demo-login.local` (git-ignored, `{"email","password"}`) exists at deploy time, its credentials ship in the public `config.json`, so treat that account as public. To turn it off, disable the Cognito user and redeploy without the file:
`aws cognito-idp admin-disable-user --user-pool-id <UserPoolId> --username demo@firstsignal.demo --profile homesafe`

## Before → after: what the AWS Well-Architected review changed

We ran the **Agent Toolkit for AWS `aws-well-architected-review` skill** on v1. It was a full review of all 261 best practices plus the Generative AI Lens. Then we implemented its top recommendation and replayed the **identical** disaster surge:
- the same 1,200 synthetic citizens in 120 s
- the same retry behaviour
- the same AWS account and quotas: 10 concurrent Lambdas and 200 Bedrock requests per minute

| | v1 (before review) | v2 (after review) |
|---|---|---|
| Reports lost | **772 of 1,200 (64%)** | **0** |
| Life-threatening reports lost | **181 of 288** | **0** |
| Duplicates from people re-tapping Send | 3 | 0 |
| Requests sent (re-taps included) | 3,050 | 1,200 |
| Time until a responder can see the report, p95 | 7.7 s | **0.69 s** |
| API 5XX / Lambda throttles during the surge | 2,644 / 3,555 | **0 / 0** |
| Prompt-injection attacks that faked a P1 rescue | 3 of 12 | 1 of 12 (3 held for human review) |

Where to find the details:
- **The review:** [`review/01-before/`](review/01-before/aws-well-architected-review-report.md)
- **Why we chose this fix:** [`review/DECISION.md`](review/DECISION.md)
- **Re-review and score change:** [`review/02-after/`](review/02-after/)
- **Measurements:** [`evidence/comparison/comparison.md`](evidence/comparison/comparison.md)

## Architecture (v2)

```
Citizen ─► CloudFront + S3 (React PWA)
   └─ POST /reports ─► API Gateway ──(service integration, no Lambda)──► DynamoDB PutItem
                         • request validation • idempotent on clientReportId • 202 in ms
                         • priority lane decided at the edge (toggle OR life-threat words in 6 languages)
DynamoDB Stream ─► EventBridge Pipes ─► SQS critical lane ─┐   (each lane has a DLQ)
                                      └► SQS standard lane ─┴► Triage worker (Lambda, per-lane concurrency budgets)
       worker: Rekognition → language (Nova Micro) → Bedrock Guardrail (prompt attack) → triage
               Nova Lite → Nova Micro → rules (PROVISIONAL) → idempotent write → Location geofences
EventBridge Scheduler ─► re-triage PROVISIONAL / stuck reports every 2 min
Location geofence ENTER ─► EventBridge ─► WristNotifier (DLQ) ─► Web Push ─► phone ─► Galaxy Watch
Responder console ─► Cognito ─► API Gateway ─► Lambda (GSI query, no table scans; sitrep with Nova Pro)
CloudWatch: 6 alarms → ops SNS · dashboard · X-Ray · EMF metrics      CDK Aspects: architecture guardrails
```

**AWS services:**
- **AI:** Amazon Bedrock (Nova Lite, Micro, Pro, plus Guardrails), Amazon Rekognition, Amazon Polly
- **Maps and routing:** Amazon Location Service (Maps, Places, Geofences)
- **Intake and messaging:** Amazon API Gateway, Amazon DynamoDB (+ Streams), Amazon EventBridge (rules, Pipes, Scheduler), Amazon SQS, Amazon SNS
- **Compute and hosting:** AWS Lambda, Amazon S3, Amazon CloudFront
- **Identity and operations:** Amazon Cognito, Amazon CloudWatch, AWS X-Ray, AWS IAM, AWS CDK / CloudFormation

## Repository

| Path | What |
|---|---|
| `infra/` | AWS CDK app (TypeScript). `vtl/` holds the API Gateway mapping templates; `lib/guardrails/` holds the CDK Aspects that fail synth on regressions |
| `services/py/` | Python Lambdas: worker, fallback, guard, retriage, reports API, sitrep, uploads |
| `services/notifier/` | Node.js Web Push notifier |
| `web/` | React + Vite + Tailwind + React Bits: landing page, `/report`, `/console` |
| `tools/surge/` | Surge Lab: seeded load generator, DynamoDB reconciler, CloudWatch snapshots, replay videos, injection red team, before/after comparison |
| `review/` | Well-Architected review reports (before and after), the decision record and the score change |
| `evidence/` | Raw results of every measured run |

Git tags:
- `v1.0-before-review`: the code the review assessed
- `v2.0-after-review`: the code after the fixes

## Deploy

You need:
- the AWS CLI, with a profile `homesafe` (the CDK app is pinned to one account and Region)
- Node 20+
- the AWS CDK
- `uv`

```powershell
cd services/notifier; npm ci; cd ../../web; npm ci; cd ../infra; npm ci; cd ..
npx --yes web-push generate-vapid-keys --json > infra/.vapid.json   # Web Push keys (untracked)
./scripts/deploy.ps1 -Stage after      # v2  (deploy v1 from tag v1.0-before-review with -Stage before)
```

## Reproduce the before/after

```powershell
$env:PYTHONUTF8='1'
uv run --no-project --with httpx --with rich python tools/surge/surge.py --stage after --n 1200 --duration 120 --seed 2017
uv run --no-project --with boto3 --with matplotlib python tools/surge/reconcile.py evidence/after/surge/<runId>
uv run --no-project --with httpx python tools/surge/injection.py --stage after
cd infra; npx cdk synth -c stage=after -c demoRegression=queue-without-dlq   # guardrail FS-02 fails the synth
```

## Credits

- Photos: public-domain U.S. government images (FEMA, CBP, National Guard, USAF). See `scenario/ATTRIBUTION.md`.
- Built for the AWS Builder Center "Let the Agent Review You" hackathon.
