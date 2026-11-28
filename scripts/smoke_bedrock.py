"""One tiny call per model we plan to use, to confirm access before building."""
import json
import boto3

session = boto3.Session(profile_name="homesafe", region_name="us-east-1")
assert session.client("sts").get_caller_identity()["Account"] == "889081505556"
brt = session.client("bedrock-runtime")

for model in ["us.amazon.nova-lite-v1:0", "us.amazon.nova-micro-v1:0", "us.amazon.nova-pro-v1:0",
              "us.anthropic.claude-haiku-4-5-20251001-v1:0"]:
    try:
        r = brt.converse(
            modelId=model,
            messages=[{"role": "user", "content": [{"text": "Reply with the single word: ready"}]}],
            inferenceConfig={"maxTokens": 10, "temperature": 0},
        )
        print(f"OK   {model}: {r['output']['message']['content'][0]['text'].strip()!r} "
              f"({r['usage']['inputTokens']}in/{r['usage']['outputTokens']}out, {r['metrics']['latencyMs']}ms)")
    except Exception as e:  # noqa: BLE001
        print(f"FAIL {model}: {type(e).__name__}: {str(e)[:200]}")
