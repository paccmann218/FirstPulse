"""Probe which AWS services the Naomi account can actually call (free-plan accounts block some)."""
import boto3

s = boto3.Session(profile_name="homesafe", region_name="us-east-1")
assert s.client("sts").get_caller_identity()["Account"] == "889081505556"

probes = {
    "comprehend": lambda: s.client("comprehend").detect_dominant_language(Text="hello there friend"),
    "translate": lambda: s.client("translate").translate_text(Text="hola amigo", SourceLanguageCode="es", TargetLanguageCode="en"),
    "translate(auto)": lambda: s.client("translate").translate_text(Text="hola amigo, ayuda", SourceLanguageCode="auto", TargetLanguageCode="en"),
    "rekognition": lambda: s.client("rekognition").describe_projects(MaxResults=1),
    "polly": lambda: s.client("polly").describe_voices(LanguageCode="es-US"),
    "transcribe": lambda: s.client("transcribe").list_transcription_jobs(MaxResults=1),
    "geo-places": lambda: s.client("geo-places").reverse_geocode(QueryPosition=[-95.462, 29.69], MaxResults=1),
    "location": lambda: s.client("location").list_geofence_collections(MaxResults=1),
    "sqs": lambda: s.client("sqs").list_queues(MaxResults=1),
    "stepfunctions": lambda: s.client("stepfunctions").list_state_machines(maxResults=1),
    "pipes": lambda: s.client("pipes").list_pipes(Limit=1),
    "scheduler": lambda: s.client("scheduler").list_schedules(MaxResults=1),
    "wafv2": lambda: s.client("wafv2").list_web_acls(Scope="REGIONAL", Limit=1),
    "fis": lambda: s.client("fis").list_experiment_templates(maxResults=1),
    "secretsmanager": lambda: s.client("secretsmanager").list_secrets(MaxResults=1),
    "kms": lambda: s.client("kms").list_keys(Limit=1),
    "xray": lambda: s.client("xray").get_sampling_rules(),
    "synthetics": lambda: s.client("synthetics").describe_canaries(MaxResults=5),
    "bedrock-guardrails": lambda: s.client("bedrock").list_guardrails(maxResults=1),
    "appsync": lambda: s.client("appsync").list_apis(maxResults=1),
    "budgets": lambda: s.client("budgets").describe_budgets(AccountId="889081505556", MaxResults=1),
}
for name, fn in probes.items():
    try:
        fn()
        print(f"OK    {name}")
    except Exception as e:  # noqa: BLE001
        print(f"FAIL  {name}: {type(e).__name__}: {str(e)[:150]}")
