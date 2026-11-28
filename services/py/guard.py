"""Amazon Bedrock Guardrails check on untrusted citizen input (prompt-attack filter) before it reaches the triage model."""
import os

import boto3
from botocore.config import Config

GUARDRAIL_ID = os.environ.get("GUARDRAIL_ID", "")
GUARDRAIL_VERSION = os.environ.get("GUARDRAIL_VERSION", "DRAFT")
_bedrock = boto3.client("bedrock-runtime", config=Config(retries={"mode": "adaptive", "max_attempts": 4}, read_timeout=15))


def check_input(*texts: str) -> dict:
    """Return {"intervened": bool, "filters": [...]} for the citizen-provided text(s)."""
    content = [{"text": {"text": t[:4000]}} for t in texts if t and t.strip()]
    if not GUARDRAIL_ID or not content:
        return {"intervened": False, "filters": [], "checked": False}
    r = _bedrock.apply_guardrail(guardrailIdentifier=GUARDRAIL_ID, guardrailVersion=GUARDRAIL_VERSION,
                                 source="INPUT", content=content)
    filters = []
    for a in r.get("assessments", []):
        for f in (a.get("contentPolicy") or {}).get("filters", []):
            if f.get("action") == "BLOCKED" or f.get("detected"):
                filters.append(f.get("type"))
    return {"intervened": r.get("action") == "GUARDRAIL_INTERVENED", "filters": sorted(set(filters)), "checked": True}
