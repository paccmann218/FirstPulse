# FirstSignal

**AI-triaged distress reporting for when 911 lines jam.**

During Hurricane Harvey, Houston 911 received more than 56,000 calls in about a day, against a normal 8,000. People turned to social media, and some waited up to 72 hours for rescue. FirstSignal is a web app for moments like that:

- **Citizens** report from any phone, in any language, by text, voice or photo. No app install and no account.
- **The report is understood and triaged.**
  - Amazon Rekognition reads the photo.
  - Amazon Bedrock (Amazon Nova) translates the report and triages it: P1 to P4, category, number of people, hazards and a rationale.
  - Amazon Location Service geocodes it and checks which rescue team's geofenced zone it falls in.
- **Responders** see a live map and a priority feed in a console protected by Cognito, and can generate an AI situation report.
- **Wrist alerts:** P1 and P2 reports trigger a Web Push to the owning team's devices. On an Android phone, the push is mirrored to a paired Samsung Galaxy Watch.
- **Citizens get a reply** in their own language. The safety guidance in it is vetted and static, not model-generated, and Amazon Polly speaks it aloud.

> Demo system with synthetic data. Not an emergency service. In an emergency, call 911.

## Architecture (v1)

```
Citizen browser ──► CloudFront + S3 (React PWA)
        │
        ├─ POST /uploads ──► API Gateway ──► Lambda (presign) ──► S3 (photos, voice)
        └─ POST /reports ──► API Gateway ──► Lambda "intake"
                                   ├─ Amazon Rekognition (labels, moderation)
                                   ├─ Comprehend + Translate (falls back to Amazon Nova Micro)
                                   ├─ Amazon Bedrock · Nova Lite (triage via tool use)
                                   ├─ Amazon Location Service (reverse geocode, geofence evaluation)
                                   ├─ DynamoDB (reports)
                                   ├─ SNS (P1 duty-officer alert)
                                   └─ Polly (spoken reply)
Location geofence ENTER ──► EventBridge ──► Lambda "wrist notifier" ──► Web Push ──► phone ──► Galaxy Watch
Responder console ──► Cognito ──► API Gateway ──► Lambda (reports API, sitrep via Nova Pro)
```

## Repository

| Path | What |
|---|---|
| `infra/` | AWS CDK app (TypeScript) |
| `services/py/` | Python Lambda functions |
| `services/notifier/` | Node.js Web Push notifier |
| `web/` | React + Vite + Tailwind + React Bits front end (landing page, `/report`, `/console`) |
| `tools/surge/` | Surge Lab: a seeded load generator, a reconciler against DynamoDB, CloudWatch snapshots and replay videos |
| `tools/shots/` | Playwright scripts that take screenshots and recordings |
| `scenario/` | Rescue-team zones, public-domain photos and attribution |
| `evidence/` | Stack outputs and surge-run results |

## Deploy

You need the AWS CLI with a profile named `homesafe`, Node 20+, the AWS CDK, and `uv`. The CDK app is pinned to one account and Region.

```powershell
cd services/notifier; npm ci; cd ../../web; npm ci; cd ../infra; npm ci; cd ..
npx --yes web-push generate-vapid-keys --json > infra/.vapid.json   # Web Push keys (untracked)
./scripts/deploy.ps1 -Stage before
```

## Surge Lab

```powershell
$env:PYTHONUTF8='1'
uv run --no-project --with httpx --with rich python tools/surge/surge.py --stage before --n 1200 --duration 120
uv run --no-project --with boto3 --with matplotlib python tools/surge/reconcile.py evidence/before/surge/<runId>
```
