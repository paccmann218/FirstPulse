# My Emergency App Worked Perfectly. Then There Was an Emergency.

*November 2026 · Let the Agent Review You — AWS Builder Challenge*

I first built FirstSignal as a project for a college hackathon. The idea was to make it easier for people to report emergencies, especially when normal channels might be overwhelmed.

At the time, I got it working well enough for a demo. But I kept wondering what would happen if it had to handle a real surge of people asking for help.

So I decided to bring the project back, rebuild it on AWS, and put it through a much tougher test.

I simulated 1,200 people reporting a flood within two minutes. The result? **772 reports were lost.** Even worse, 181 of those were reports indicating that someone was trapped or injured.

That was an uncomfortable result for an application whose entire purpose was to make sure emergency reports didn't get lost.

For this AWS Builder challenge, I used the AWS Agent Toolkit's Well-Architected Review skill to investigate what went wrong, fix the biggest architectural weakness, and run the exact same simulation again.

**Video walkthrough:** https://youtu.be/7XhtjVbTm8c

## Why revisit an emergency reporting app?

During disasters, the number of people asking for help can increase dramatically in a short period. Systems that work perfectly on an ordinary day can struggle when everyone needs them at once.

That isn't just a theoretical concern. During Hurricane Harvey, Houston's 911 centre received more than 56,000 calls in about a day, compared with around 8,000 on a normal day. In 2024, Hawke's Bay's emergency website went down after receiving around 32,000 visits in a few hours.

I wanted to find out whether the application I'd built for a hackathon could handle that kind of demand. This time, I wanted to go beyond making the demo work and actually test the architecture behind it.

## What FirstSignal does

![The FirstSignal landing page](images/01-cover-landing.png)

FirstSignal is a multilingual emergency reporting platform. Anyone can submit a report from a phone without installing an app or creating an account.

A person can describe what happened through text, voice or a photograph, share their location, and indicate whether someone is trapped or injured.

![The citizen report page](images/02-citizen-report.png)
*People can write or speak, share a location, and flag a life-threatening situation.*

The report is analysed using Amazon Rekognition and Amazon Nova on Amazon Bedrock. Nova translates and triages it, assigning a priority from P1 to P4, along with a category, hazards, people involved and a short explanation.

Amazon Location Service maps the report and identifies the relevant rescue team's geofenced area. EventBridge and Lambda handle routing, while Web Push notifications alert responders. Notifications can also be mirrored to a Samsung Galaxy Watch.

One important decision: **the model does not invent emergency safety instructions.** Nova handles understanding and triage, but the spoken safety guidance comes from a fixed list I vetted beforehand, translated and voiced using Amazon Polly. I didn't want a model improvising instructions for someone standing in floodwater.

The responder console provides a live map, a priority feed and a situation-report feature powered by Nova Pro. All reports in the demonstration are synthetic.

![The responder console](images/03-responder-console.png)
*The responder console during a simulated flood. The reports in this screenshot are synthetic samples, with no street addresses.*

## The first test: 772 reports lost

My original implementation was straightforward. A single synchronous Lambda function handled almost everything: understanding the report, translation, AI triage, location processing, saving the report and returning a response.

The problem was the order of operations. **The report was saved at step five.** Until that database write succeeded, the report existed only inside the request.

![v1 architecture](images/04-v1-architecture.png)
*v1: the report had to pass through several services before it was saved.*

It worked during demonstrations. My initial test of 45 reports was successful, with 98% critical-case recall.

But I wanted a test that was less polite than a demo.

I built a small tool called Surge Lab. It generates 1,200 synthetic citizens reporting a flood within 120 seconds. The reports cover six languages: English, Spanish, Vietnamese, Chinese, Arabic and Hindi. 24% involve life-threatening situations.

The simulation includes retries, just like a real phone might retry after a failed submission. A separate reconciler checks DynamoDB afterwards to count how many reports were actually stored.

The first run was bad.

**772 of 1,200 reports were lost, including 181 of the 288 life-threatening reports.**

CloudWatch showed:

- 3,555 Lambda throttles.
- 2,644 API 5XX errors.
- 358 Bedrock throttles.
- Three duplicate reports.
- Nine cases where a report was stored but the citizen was told it had failed.

![The v1 surge replay](images/05-v1-surge.png)
*The v1 surge. Red bars are requests that failed. Green bars were accepted.*

There were no alarms configured to tell me this was happening.

The model itself wasn't the main problem. Reports were being sent through Rekognition, Bedrock, Location Service and Lambda before they ever reached DynamoDB. If one dependency throttled, the entire request failed.

I had built an application that would only accept someone's request if every part of the pipeline was available at that moment.

That was the problem I wanted the review to investigate.

## Asking an agent to review the architecture

The *Let the Agent Review You* challenge asks builders to use the Well-Architected Review skill from the AWS Agent Toolkit, identify a real weakness, implement a recommendation and demonstrate the improvement.

I used Claude Code with the AWS Agent Toolkit's `aws-core` plugin.

Rather than asking for a generic architecture review, I explicitly instructed Claude Code to use the Well-Architected Review skill, inspect the actual infrastructure and configuration, make no modifications, and distinguish verified findings from potential risks.

![The review prompt and skill loading](images/06-review-prompt.png)
*Claude Code loading `aws-core:aws-well-architected-review`.*

The skill evaluated 261 AWS Well-Architected best practices across seven pillars, along with 51 additional Generative AI Lens practices because FirstSignal processes citizen-submitted content using an LLM.

It inspected my CDK code, Lambda handlers and live CloudFormation stack using read-only calls. The review ran eight parallel passes and produced a 1,186-line report.

![Eight review passes](images/07-eight-pillar-passes.png)
*Eight passes, one for each pillar plus the Generative AI Lens.*

The overall maturity score was **2.4 out of 5**, with five Critical and 36 High findings.

![The v1 review report](images/08-review-report.png)
*The review report, with coverage across all 261 best practices.*

The most important finding was RC-1:

> Synchronous, quota-coupled intake loses life-safety reports under surge.

The review connected this to several reliability practices:

- **REL01-BP03:** Accommodate fixed service quotas through architecture.
- **REL04-BP02:** Implement loosely coupled dependencies.
- **REL05-BP01:** Design for graceful degradation.
- **PERF02-BP04:** Right-size compute.
- **OPS06-BP01:** Use alarms to detect failures.

These findings explained what my load test had already exposed. The application depended on services with fixed limits, and all of them were on the path between a citizen pressing Send and their report being stored.

The review also identified a prompt-injection risk. I tested 12 messages containing instructions aimed at manipulating the triage model. Three were classified as P1 trapped-person reports, even though they were not genuine emergencies.

![A prompt-injection test](images/09-prompt-injection.png)
*One of the 12 tests. v1 marked it P1. v2 marks it P4.*

So there were two problems worth addressing: reports were being lost under load, and untrusted citizen input could manipulate AI triage.

## Choosing the fix

The review included an Eisenhower matrix to help prioritise its findings. It placed the storage-first intake recommendation in the Plan category, while items such as alarms, point-in-time recovery and idempotency were marked Do First.

![The review's Eisenhower matrix](images/10-eisenhower-plan.png)

I chose RC-1.

It was the most important finding because I could measure its impact directly: 181 life-threatening reports had disappeared in the simulation.

I also had a way to verify the fix. I could run the exact same test again, with the same seed, retry behaviour, AWS account and service quotas.

I didn't want to solve this by simply requesting higher AWS limits. The architecture needed to work within the limits it already had.

## Rebuilding the intake pipeline

The biggest change in v2 was simple in principle:

**Save the report first. Process it afterwards.**

![v2 architecture](images/11-v2-architecture.png)
*v2: reports reach DynamoDB before AI processing begins.*

The `POST /reports` endpoint is now an API Gateway service integration that writes directly to DynamoDB. There is no Lambda or Bedrock call on the initial intake path.

Each report receives a client-generated `clientReportId`. DynamoDB uses a conditional write to prevent duplicate submissions. If someone taps Send again, the phone receives a duplicate response instead of creating another report.

Most importantly, responders can see the report on the map with status `RECEIVED` within a second, even if AI processing is still running or temporarily unavailable.

![v1 and v2 intake code](images/12-code-before-after.png)
*Left: v1 saves the report after the model calls. Right: v2 writes it to DynamoDB first.*

### Two processing lanes

Life-threatening reports should not wait behind routine ones.

I introduced separate critical and standard processing lanes. A report enters the critical lane if the citizen selects the trapped-or-injured option or if its text contains a recognised life-threatening phrase in any of the six supported languages.

This second rule was added after an early test showed that people sometimes described an emergency without using the toggle.

DynamoDB Streams feed two EventBridge Pipes, which send reports to separate SQS queues. Each queue has its own dead-letter queue and processing budget.

Critical workers get four concurrent executions, standard workers get two, leaving capacity for the responder console and other functions.

### Handling AI failures

Once a report is safely stored, the workers can process it independently.

Bedrock calls use retries with backoff. Nova Lite is tried first, with Nova Micro as a fallback if Lite is throttled.

If both models are unavailable, a multilingual rules engine assigns a provisional priority. A report describing someone trapped or injured can still be marked P1 and displayed to responders while AI triage catches up.

The model updates the report later, but it cannot erase the fact that the request was received.

I also added an Amazon Bedrock Guardrail to detect prompt attacks before triage. Flagged reports are held for human review rather than being dispatched based on a potentially manipulated model response.

The safety guidance remains separate from AI-generated text: the model classifies the emergency, while citizens receive instructions from the fixed, vetted guidance table.

### Making reliability harder to accidentally remove

I added CloudWatch alarms for critical reports waiting too long and messages entering dead-letter queues, along with an operations dashboard, X-Ray tracing and API access logs.

The reports table now has point-in-time recovery and deletion protection.

I also added CDK Aspects that fail `cdk synth` if important reliability safeguards are removed. For example, a work queue without a dead-letter queue or a table without point-in-time recovery now stops the infrastructure synthesis.

![A guardrail failing cdk synth](images/13-guardrail-fails-synth.png)
*A queue without a dead-letter queue now fails `cdk synth`.*

I wanted the fixes to be part of the infrastructure itself, not just a checklist I might forget during the next change.

## The second test: zero reports lost

Once v2 was ready, I ran the same Surge Lab simulation again.

Same 1,200 synthetic citizens. Same seed. Same retry behaviour. Same AWS account and service quotas.

The architecture was what changed.

![v1 versus v2 delivery](images/14-before-vs-after.png)

| Metric | v1 | v2 |
|---|---:|---:|
| Reports lost | 772 | **0** |
| Life-threatening reports lost | 181 | **0** |
| Duplicate reports | 3 | **0** |
| Stored but reported as failed | 9 | **0** |
| Requests sent, including retries | 3,050 | 1,200 |
| Accepted on first try | 17.7% | **100%** |
| Acceptance latency, p95 | 5.47 s | 0.72 s |
| Responder visibility, p95 | 7.7 s | 0.69 s |
| Critical recall (P1/P2) | 98.1% | 100% |
| API 5XX errors | 2,644 | **0** |
| Lambda throttles | 3,555 | **0** |
| Bedrock throttles | 358 | 169 |

Bedrock still throttled 169 times in v2. But retries, the Nova Micro fallback and the rules engine absorbed those throttles. None resulted in a lost report.

There is one important distinction: standard reports can wait around two to three and a half minutes for AI triage during the surge. That is due to Bedrock's 200-requests-a-minute limit. Those reports are already stored and visible to responders within a second, with status `RECEIVED`. They are waiting for a label, not waiting to be received.

Critical reports are processed first.

The critical time-to-triage p95 was 62.1 seconds in v2, compared with 10.2 seconds for the surviving reports in v1. That comparison needs context: v1's number only includes the 107 critical reports that were stored. The other 181 have no triage time because they have no database record. In v2, the measurement covers all 288 critical reports.

![The v2 surge replay](images/15-v2-surge.png)
*The v2 replay at the same scale. With no failed submissions, users don't need to keep retrying.*

## Did the review improve too?

I ran the same Well-Architected Review skill again against the updated code and live v2 stack.

![The re-review score delta](images/16-re-review.png)

Every pillar improved.

| Pillar | v1 | v2 |
|---|---:|---:|
| Operational Excellence | 2.0 | 2.6 |
| Security | 2.4 | 2.6 |
| Reliability | 2.1 | 2.8 |
| Performance Efficiency | 2.9 | 3.3 |
| Cost Optimization | 2.7 | 2.9 |
| Sustainability | 2.2 | 3.2 |
| Cloud Foundations | 1.7 | 2.0 |
| Overall maturity | 2.4 | **2.9** |
| Generative AI Lens | 3.0 | 3.3 |

All five Critical findings were closed, and High findings dropped from 36 to 16. The three Critical findings in the Generative AI Lens, covering overload handling, throughput scaling and failure recovery, also dropped to zero.

I don't want to present 2.9 as a perfect score. The second review still found issues I need to address.

The guardrail currently fails open if its call errors. Geofence routing is not retried after the conditional write. Some Rekognition and Polly failures are not handled. Citizens stop polling for updates after 180 seconds, while standard-lane p95 triage time during the surge was 213 seconds. That means some people may stop checking before their update arrives.

The new alarms also have nobody subscribed to receive them yet.

The review additionally flagged that Surge Lab does not load-test the new status-polling path. WAF, CloudTrail, Bedrock invocation logging, backup and disaster-recovery work, and a deployment pipeline that runs Surge Lab are still on my list.

Passing the same load test does not mean the system is finished. The second review helped make that clear.

## A few things that didn't go as planned

The review almost ran against the wrong AWS account. The plugin's MCP server picked up my machine's default AWS profile, which belonged to a different account. I pinned the project's profile and checked the caller identity before continuing with the read-only calls.

I also ran out of Claude Code usage halfway through the review. Three of the eight parallel passes had finished when I hit the five-hour limit. The report finished after the limit reset.

Then there was the first v2 surge test. Initially, I routed reports into the critical queue only when the person selected the trapped-or-injured toggle. Nothing was lost, but the critical time-to-triage p95 was 183 seconds because nearly 30% of critical reports never used the toggle and ended up behind routine ones.

Adding life-threat phrases in six languages brought that p95 down to 62 seconds.

One prompt-injection test still gets through, in Vietnamese. The guardrail's prompt-attack detection is stronger in English. The result is still imperfect: one of the 12 test messages can become a fake P1, while three are held for human review.

I have left these limitations in the results rather than presenting the second run as a complete solution.

## What I took away from this

FirstSignal began as a one-day college hackathon project. Bringing it back gave me a chance to work on the same idea with a very different goal: not just getting a demo to work, but finding out what would happen when the system was under pressure.

The most useful part of the Well-Architected Review was that it connected an actual failure to specific architectural decisions. It pointed to the synchronous intake path, identified the relevant best practices, and gave me a concrete finding to work on.

But the review alone didn't prove anything. I still had to change the architecture and run the same test again.

A few things I'll carry into future projects:

- **Test the conditions the application is built for.** v1 passed every demo. Surge Lab showed what happened under the load FirstSignal was meant to handle.
- **Design around the limits you actually have.** Ten concurrent Lambda executions and 200 Bedrock requests a minute were enough once report storage stopped depending on them.
- **Measure the outcome that matters.** Lost reports, especially lost life-threatening reports, told me more than a utilisation graph.
- **Use reviews to find problems, then verify the fixes yourself.** The agent identified the issue. The second simulation showed whether the change worked.
- **Make important safeguards part of the build.** A queue without a dead-letter queue or a table without point-in-time recovery now fails `cdk synth`.

The biggest change wasn't making the AI faster. It was making sure someone could ask for help even when the AI was having a bad day.

## Try FirstSignal

The updated version is available to try:

**Live application:** https://d2csrya57cfbvt.cloudfront.net

**Responder console:** https://d2csrya57cfbvt.cloudfront.net/console

Use the demo login to access the responder console.

**Original v1:** https://dc2uyhrim2x4.cloudfront.net

**Source code and evidence:** https://github.com/paccmann218/FirstPulse

Both review reports are in `review/01-before` and `review/02-after`. The load-test results are in `evidence/`.

All reports used in the project are synthetic. Photos are public-domain U.S. government images (FEMA, CBP, National Guard, USAF). FirstSignal is a prototype, not an actual emergency service. In a real emergency, contact your local emergency number.

Built with Claude Code and the AWS Agent Toolkit's Well-Architected Review skill.

**AWS services used:** Amazon Bedrock (Nova Lite, Nova Micro, Nova Pro and Guardrails), Amazon Rekognition, Amazon Polly, Amazon Location Service, API Gateway, DynamoDB, EventBridge, SQS, SNS, Lambda, S3, CloudFront, Cognito, CloudWatch, X-Ray, IAM and AWS CDK. Comprehend and Translate are used for language when the account subscriptions are active.
