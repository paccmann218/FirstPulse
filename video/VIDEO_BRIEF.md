# VIDEO BRIEF: FirstSignal, "Let the Agent Review You" (AWS Builder Center hackathon)

This brief holds everything the video pipeline needs. All paths are relative to the repo root `D:\Desktop\Andrea\agentreview`.

**Live links** (both stay up until judging ends, so any scene can be re-shot):

| Version | Site | Report page | Responder console |
|---|---|---|---|
| **v2, after the review** | https://d2csrya57cfbvt.cloudfront.net | https://d2csrya57cfbvt.cloudfront.net/report | https://d2csrya57cfbvt.cloudfront.net/console (press **Use demo login**) |
| **v1, before the review** | https://dc2uyhrim2x4.cloudfront.net | https://dc2uyhrim2x4.cloudfront.net/report | https://dc2uyhrim2x4.cloudfront.net/console (no demo button; sign-in is in `infra/.demo-users.local`, never on screen) |

---

## 1. Hard requirements (from the hackathon)

- **Length:** **3:00 or less** (target 2:50).
- **The video must show:**
  - (a) the state the review flagged
  - (b) the change made
  - (c) the improved result
- **The review must visibly come from the Agent Toolkit Well-Architected Review skill.** Show the prompt *"Use the Well-Architected Review skill of Agent Toolkit to review this project"* and the skill running (`aws-core:aws-well-architected-review`).
- **Judging (25% each):** technical innovation, craft and execution, usefulness and impact, creativity and storytelling.

## 2. Logline and tone

> **"When 911 jams, the first signal still gets through." An AI architecture review found that my disaster-reporting app silently lost 64% of cries for help during a surge, including 181 people who said someone was trapped. One architectural fix later, the same 1,200 people got through: zero lost.**

- **Tone:** urgent but calm, documentary. Think a public-service film crossed with an engineering demo, not hype.
- **Emotional beat:** the people behind the numbers ("181 of them said someone is trapped").
- **Technical beat:** the root cause was architecture, not AI. A new account allows 10 concurrent Lambdas, and v1 did the AI work *before* saving the report.
- **Visual identity:** warm paper (#F7F4EE), ink (#0E1A2B), signal red (#E5372B), ok green (#1F9D6B), amber (#F2A33A), blue (#2F6FEB).
  - Fonts: **Instrument Serif** for titles, **Inter Tight** for UI and captions, **JetBrains Mono** for numbers and code.
  - **Light theme only**, never a dark-mode look. The brand mark is a red dot with concentric rings ("signal").
- **Music:** low, pulsing ambient (heartbeat-like) under the "before" section. It opens into a warmer, hopeful tone at the "after" reveal. No lyrics.

## 3. Key numbers (all measured and reproducible; use them exactly)

**Surge Lab scenario:** 1,200 synthetic citizens in 120 s (Harvey-scale), 6 languages, 288 life-threatening reports. Same seed, same client (10 s timeout, up to 2 re-taps), same AWS account and quotas (10 concurrent Lambdas, 200 Bedrock RPM).

| Caption | Before (v1) | After (v2) |
|---|---|---|
| Reports lost | **772 of 1,200 (64%)** | **0** |
| Life-threatening reports lost | **181 of 288** | **0** |
| Requests sent (people re-tapping Send) | 3,050 | 1,200 |
| Duplicates | 3 | 0 |
| "Told it failed" but actually stored | 9 | 0 |
| Visible to responders, p95 | 7.7 s | **0.69 s** |
| Accept latency, p95 | 5.47 s | **0.72 s** |
| API 5XX errors | 2,644 | **0** |
| Lambda throttles | 3,555 | **0** |
| Alarms that fired | none (0 alarms existed) | 6 alarms configured |
| Prompt-injection attacks that faked a P1 | 3 of 12 | 1 of 12 (3 held for human review) |
| Critical reports triaged | 107 of 288 survived | **288 of 288**, p95 62 s |

**Review numbers (v1):** 261 best practices assessed, plus 51 from the GenAI Lens. Overall maturity **2.4 / 5**. **5 Critical, 36 High.**

**Re-review (v2):** see §7.

**Real-world context** (use as on-screen citations, small text):
- Houston 911 took more than 56,000 calls in about a day during Hurricane Harvey, against a normal ~8,000 (NPR, 2017).
- Some residents waited up to 72 h for rescue (Houston Chronicle, 2018).
- Hawke's Bay's emergency site was overwhelmed with 32,000 visits against a normal ~150 a day (Hawke's Bay CDEM).

## 4. Timed shot list (target 2:50)

| # | Time | Section | Visual (asset → in/out) | On-screen text / caption | VO (see §5) |
|---|---|---|---|---|---|
| 1 | 0:00–0:12 | **Hook** | Black-free warm paper background. Animated count-up "56,000" in Instrument Serif. Then a cut to `before/before-surge-replay.mp4` **31.0–35.6 s** (the final red wall, "781 gave up") | "Houston 911, Hurricane Harvey: 56,000 calls in a day." · "NPR, 2017" | VO-1 |
| 2 | 0:12–0:30 | **What I built** | `before/before-citizen-flow.mp4` **0–24 s** (phone frame, Spanish report, hold to send), then **24–37 s** (result: spoken Spanish reply). Overlay a small watch mock showing "P1 · Trapped" | "FirstSignal: report in any language → AI triage → the right rescue team's watch buzzes" | VO-2 |
| 3 | 0:30–0:42 | Console + AWS breadth | `before/before-surge-console.mp4` **0–10 s** (map with team zones, feed). Overlay chips: Bedrock · Nova · Rekognition · Polly · Location Service · EventBridge · Lambda · DynamoDB · Cognito · CloudFront | "Built on 16 AWS services" | VO-3 |
| 4 | 0:42–1:02 | **The review** | `raw/review-session.mp4`: **09:31–09:45** (the end of my review prompt with its strict constraints, then `Skill(aws-core:aws-well-architected-review) · Loaded skill`), then **10:00–10:20** (skill loaded and running), then **15:00–15:20** (8 pillar passes launching). Speed-ramp 4–8×. Then still `review/01-verdict-before.png` (2.4 / 5, 5 Critical). Then prove it's the real report: `review/report-scroll-before.mp4` **0–3 s** (the committed report file, its "produced by the Agent Toolkit… skill" line and Coverage Audit 261 / 261) and a 1.5 s flash of `review/07-proof-of-run.png` (the recording at 22:40 matches the final report; framework fetched live; git order v1 → review → fix) | "Agent Toolkit · Well-Architected Review skill" · "261 best practices + Generative AI Lens" · "Maturity 2.4 / 5 · 5 Critical" | VO-4 |
| 5 | 1:02–1:24 | **What it flagged + proof** | Still `review/02-finding-rc1.png` (the finding, quoted word for word, with the evidence the skill cited). Optional 2 s: `review/03-eisenhower-plan.png` (the skill's own priority matrix, RC-1 marked "Implemented in v2"). Then `before/before-surge-replay.mp4` **0–31 s** at 2× (red bars). Then `before/lambda-throttles.png` and `before/api-errors.png` | "772 reports lost · 181 said someone is trapped" · "3,555 Lambda throttles · 2,644 errors · 0 alarms" | VO-5 |
| 6 | 1:24–1:34 | Bonus finding | Still `review/05-injection.png`: the attack message, v1 "P1 · Trapped" vs v2 "P4 · Other", 3 of 12 → 1 of 12 | "3 of 12 fake messages hijacked the AI into P1" | VO-6 |
| 7 | 1:34–2:02 | **The fix** | Architecture animation (§6 `architecture-after.png`): API Gateway → DynamoDB (no Lambda) → Streams → Pipes → critical/standard SQS → worker → Nova Lite → Micro → rules. Then still `review/04-code-before-after.png` (v1 saves at line 97 after five AI/geo steps; v2 saves first with a conditional put). Optional extra flashes: `services/py/worker.py` fallback loop, `infra/lib/guardrails/index.ts` | "Store first · then triage" · "Critical lane first" · "Nova Lite → Nova Micro → rules" · "Guardrail on citizen text" | VO-7 |
| 8 | 2:02–2:30 | **The result** | `after/side-by-side-surge-replay.mp4` **0–35 s** at ~1.3×. End on `after/headline-before-vs-after.png`. Short cut to `after/after-surge-console-2.mp4` **20–40 s** (pins appear instantly as grey "received", then turn red or amber) | "Same 1,200 people. Same AWS account. Same limits." · "Lost: 772 → 0" · "Critical lost: 181 → 0" | VO-8 |
| 9 | 2:30–2:42 | Citizen + watch | `after/after-citizen-flow.mp4` **22–30 s** ("safely stored in 1,384 ms"), then **≈ 55–75 s** (triage lands: P2 · Urgent + Spanish reply). Optional: phone-filmed watch buzz (user B-roll, see §8) | "Saved in a second. Triaged in seconds." | VO-9 |
| 10 | 2:42–2:52 | **Lock it in + close** | Terminal card: `ERROR [FS-02] Queue … has no dead-letter queue` (`after/guardrail-fs02.png`). Then `review/06-rereview-delta.png` (score delta, §7) → logo | "Regressions now fail the build" · "Critical findings 5 → 0" · "Well-Architected 2.4 → 2.9 (scale 1–5)" · "FirstSignal" · end card: "Try it: d2csrya57cfbvt.cloudfront.net" | VO-10 |

**Do not use:** `raw/review-session.mp4` **06:30–09:30**. It shows a ChatGPT window with personal account details. Also avoid any frame where `infra/.demo-users.local` or account IDs are readable for more than a moment.

## 5. Narration script (~400 words, about 150 wpm)

- **VO-1:** "During Hurricane Harvey, Houston's 911 got fifty-six thousand calls in a day. When the lines jam, people still need one thing: for their cry for help to get through."
- **VO-2:** "So I built FirstSignal. Anyone can report an emergency from any phone, in any language, with text, voice or a photo. AI on Amazon Bedrock triages it in seconds…"
- **VO-3:** "…puts it on the map, and buzzes the watch of the rescue team whose zone it's in. Sixteen AWS services, and it worked perfectly in every demo."
- **VO-4:** "Then I asked an agent to review it. The Agent Toolkit's Well-Architected Review skill pulled the live framework (all 261 best practices, plus the Generative AI lens), read my code and my live AWS account, and scored it two point four out of five. Five critical findings."
- **VO-5:** "The big one: my app did all its AI work before it saved the report. New AWS accounts allow ten Lambda functions at once. So I replayed a Harvey-sized surge: twelve hundred people in two minutes. Seven hundred seventy-two reports vanished. A hundred and eighty-one of them said someone was trapped. And not a single alarm fired."
- **VO-6:** "It also flagged that citizen text goes straight into the AI. One fake 'dispatcher override' message was enough to send a rescue boat to a dry street."
- **VO-7:** "So I rebuilt the front door. Now API Gateway writes every report straight into DynamoDB, with no code in the way, in under a second, and re-taps can't duplicate it. Queues feed the AI at the speed the account's quotas allow, and life-threatening reports always go first. If Bedrock is busy, it falls back to a smaller model, then to rules, and never drops a report. And a Bedrock Guardrail screens what citizens type."
- **VO-8:** "Same twelve hundred people. Same account. Same limits. Zero lost. Zero critical reports lost. Every report on the responders' map in under a second."
- **VO-9:** "For the person on the roof, it's simple: saved instantly, triaged in seconds, in their own language."
- **VO-10:** "And so it never comes back, the review's lessons now fail my build. The agent reviewed me. I got better. When 911 jams, the first signal still gets through."

## 6. Asset manifest

### Video

| Path | Duration | Size | What it shows |
|---|---|---|---|
| `video/assets/before/before-citizen-flow.mp4` | 37.1 s | 390×844 (phone) | v1 citizen: Spanish text, trapped toggle, 4 people, photo, hold-to-send, result **P2 · Urgent** with Spanish reply plus audio (3.0 s) |
| `video/assets/before/before-surge-console.mp4` | 232.4 s | 1280×800 | v1 responder console during the v1 surge. Surge runs ≈ 15–135 s; P1 toasts appear; only 36% of reports ever arrive |
| `video/assets/before/before-surge-replay.mp4` | 35.6 s | 1280×720 | Branded replay of the v1 surge at 4×: red rejected bars; counters end 1,200 / 419 / 781 / 1,850 |
| `video/assets/after/after-citizen-flow.mp4` | 93.9 s | 390×844 | v2 citizen: same flow → "safely stored in 1,384 ms" → wait → triage lands (P2 · Urgent, Spanish reply, audio). Trim the wait |
| `video/assets/after/after-surge-console.mp4` | 482.6 s | 1280×800 | v2 console during the first v2 surge (`after-harvey-1`). Surge ≈ 15–135 s; backlog gauge; drain to ≈ 330 s |
| `video/assets/after/after-surge-console-2.mp4` | 422.4 s | 1280×800 | **Preferred.** v2 console during `after-harvey-2` (keyword lanes). Surge ≈ 15–135 s; pins appear as grey "received" immediately and fill in as triage drains (≈ 135–350 s) |
| `video/assets/after/after-surge-replay.mp4` | 33.3 s | 1280×720 | Branded replay of the v2 surge: all green; counters end 1,200 / 1,200 / 0 / 0 |
| `video/assets/after/side-by-side-surge-replay.mp4` | 35.6 s | 1920×1080 | **Hero shot.** Before (left) and after (right) replays in sync |
| `video/assets/raw/review-session.mp4` | 55:24 | 1920×1200 | Screen recording of the live review session in Claude Code. Use 09:31–09:45 (end of my prompt, skill loads). 00:40–06:30 shows the full account ID on screen, so skip it, 10:00–12:30 (skill loads; live inventory; framework index), 15:00–21:00 (Generative AI Lens; 8 parallel pillar passes). **Avoid 06:30–09:30.** After 22:30 it is only an idle usage-limit screen |

### Images

| Path | What it shows |
|---|---|
| `video/assets/after/headline-before-vs-after.png` | **Hero chart:** 428 delivered / 772 lost → 1,200 delivered |
| `video/assets/before/before-surge-replay-final.png` · `video/assets/after/after-surge-replay-final.png` | Final frames of each replay |
| `video/assets/before/lambda-throttles.png` · `api-errors.png` · `bedrock-throttles.png` · `lambda-concurrency.png` · `intake-errors.png` | CloudWatch graphs during the v1 surge (throttles spike above 2,000 per minute) |
| `video/assets/after/lambda-throttles.png` · `api-errors.png` · `bedrock-throttles.png` · `lambda-concurrency.png` | Same graphs for v2 (flat zero throttles and errors) |
| `video/assets/before/before-citizen-flow-{1..4}-*.png` · `video/assets/after/after-citizen-flow-{1..4}-*.png` | Phone screenshots of the citizen flow |
| `video/assets/after/architecture-before.png` · `architecture-after.png` | Architecture diagrams (generated; see §9) |
| `video/assets/after/review-scorecard-before.png` · `review-scorecard-after.png` · `score-delta.png` | Review scorecards and pillar delta (generated; see §9) |
| `video/assets/review/01-verdict-before.png` … `06-rereview-delta.png` | **1920×1080 review stills** in the brand style, every word quoted from the review reports, code or evidence named in each footer: 01 v1 verdict (2.4 / 5, 5 Critical, 36 High) · 02 the RC-1 finding with its evidence · 03 the skill's Eisenhower plan · 04 v1 vs v2 code · 05 prompt-injection test · 06 re-review: Critical 5 → 0 as the headline, pillar scores on the 1–5 scale with what 1 and 5 mean · 07 receipts: the review recording at 22:40 next to the matching report numbers, the live-docs corpus timestamps and the git commit order. Source: `video/stills/review-stills.html`; re-render with `uv run --with playwright python video/stills/render.py` |
| `video/assets/review/report-scroll-before.mp4` · `report-scroll-after.mp4` | ~21 s, 1920×1080. Scroll through the **actual committed report files** (rendered with GitHub Markdown styles; account ID masked in the render only): title and skill line → Coverage Audit → Pillar Scorecard (v2: Score Delta) → the 261-row BP ledger racing past → RC-1 (v1) → Eisenhower plan. Re-render with `uv run --with playwright --with markdown-it-py python video/stills/report_scroll.py [report.md] [out.mp4]` |
| `video/assets/after/guardrail-fs02.png` | Terminal card of the CDK guardrail failing a regression (generated) |
| `video/assets/after/landing-*.png` · `console-*.png` | Product screenshots, desktop and phone |
| `video/assets/after/report-desktop.png` · `report-desktop-life-threat.png` · `report-phone.png` | Current citizen report page (redesigned after the flow recordings: numbered form, map card, floating send panel). The `*-citizen-flow-*` clips show the earlier layout of the same page |
| `video/assets/after/aws-stack-before-review.png` · `aws-stack-after-review.png` | Landing-page stack grid, "16 AWS services" vs "20 AWS services": every service at once, grouped by lane, with each lane's measured surge result (red for v1, green for v2). Cut between the two for a before/after beat, or use the "after" frame behind VO-3 |

### Code snippets to flash on screen (keep each under 2 s)

- `infra/vtl/put-report.vm`: lines with `ConditionExpression` and the `#foreach` keyword lane
- `services/py/worker.py`: the `for model in (PRIMARY_MODEL, FALLBACK_MODEL)` loop and `provisional_triage`
- `infra/lib/guardrails/index.ts`: the FS-01 to FS-04 header comment
- `services/py/intake.py:97` (v1, from tag `v1.0-before-review`): `table.put_item(...)` *after* the AI calls

## 7. Review score delta (fill from `review/SCORE_DELTA.md`)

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

Caption suggestion: **"Critical findings 5 → 0 · High 36 → 16 · Well-Architected 2.4 → 2.9 (of 5)"**. Lead with the Criticals. If the score is shown, show the scale with it: 1 means no applicable best practice is in place and 5 means all of them, and the skill graded FirstSignal as business-critical (life-safety), its strictest bar. Use `video/assets/review/06-rereview-delta.png` (brand fonts, 1920×1080); `video/assets/after/score-delta.png` is the older bar-chart version.

## 8. Optional user-filmed B-roll

1. On an Android phone paired with a Galaxy Watch, open `https://d2csrya57cfbvt.cloudfront.net/console`.
2. Press **Use demo login** (signs in as the public demo responder; no password to type).
3. Tap **Wrist alerts → All zones** and allow notifications.
4. Send a P1 report from another device, for example "Water up to my chest, my father is trapped in the attic" with the trapped toggle on. The watch buzzes.
5. Film the watch close-up (5–8 s) for shot 9.

## 9. Do and don't

**Do:**
- Keep every number exactly as in §3.
- Say "synthetic surge" or "simulated" at least once, and show the small "synthetic data" caption.
- Credit "Agent Toolkit for AWS · Well-Architected Review skill".
- Light theme throughout.
- Include captions for all VO.
- End by 3:00.

**Don't:**
- Claim real emergencies were handled.
- Show account IDs, passwords or personal names/emails for long.
- Use dark UI themes.
- Imply the AI model was changed (the fix was architectural).
- Overstate the injection fix (1 of 12 still gets through; say "cut from 3 to 1").
