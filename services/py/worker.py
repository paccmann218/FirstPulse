"""Asynchronous triage worker (v2). Consumes the critical and standard SQS lanes.

Each report is already durably stored (status RECEIVED) before this runs, so nothing here can lose it.
Per report:
  1. understand it: photo labels, language and translation, address
  2. guard it: Bedrock Guardrails prompt-attack check on the citizen's text
  3. triage it: Nova Lite, then Nova Micro (separate quota), then rules (PROVISIONAL, re-triaged later)
  4. write the result idempotently (conditional on the report not having moved past triage)
  5. route it: geofence evaluation -> EventBridge -> wrist alerts; SNS for P1
Batch items are processed in parallel threads and failures are reported per item (partial batch response).
"""
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from fallback import provisional_triage
from guard import check_input
from language import understand
from reply import build_reply_en, localize, synthesize
from triage import triage_report

REPORTS_TABLE = os.environ["REPORTS_TABLE"]
MEDIA_BUCKET = os.environ["MEDIA_BUCKET"]
ALERT_TOPIC_ARN = os.environ.get("ALERT_TOPIC_ARN", "")
GEOFENCE_COLLECTION = os.environ.get("GEOFENCE_COLLECTION", "")
PRIMARY_MODEL = os.environ.get("TRIAGE_MODEL", "us.amazon.nova-lite-v1:0")
FALLBACK_MODEL = os.environ.get("FALLBACK_MODEL", "us.amazon.nova-micro-v1:0")
cfg = Config(retries={"mode": "standard", "max_attempts": 5})
ddb = boto3.client("dynamodb", config=cfg)
s3 = boto3.client("s3", config=cfg)
rekognition = boto3.client("rekognition", config=cfg)
places = boto3.client("geo-places", config=cfg)
location = boto3.client("location", config=cfg)
sns = boto3.client("sns", config=cfg)
_local = threading.local()
OPEN_STATES = ("RECEIVED", "PROVISIONAL")
AI_BUSY = {"ThrottlingException", "ServiceUnavailableException", "ModelNotReadyException", "ModelTimeoutException",
           "InternalServerException", "ServiceQuotaExceededException"}


def handler(event, _context):
    records = event.get("Records", [])
    with ThreadPoolExecutor(max_workers=max(1, len(records))) as pool:
        results = list(pool.map(_safe, records))
    failures = [{"itemIdentifier": r["messageId"]} for r, ok in zip(records, results) if not ok]
    return {"batchItemFailures": failures}


def _safe(record) -> bool:
    try:
        process(json.loads(record["body"])["reportId"])
        return True
    except Exception as e:  # noqa: BLE001 - surfaced to SQS for retry, then DLQ
        print(json.dumps({"level": "ERROR", "msg": "triage failed", "messageId": record.get("messageId"),
                          "error": f"{type(e).__name__}: {str(e)[:300]}"}))
        return False


def _s(item, k, default=None):
    v = item.get(k)
    if not v:
        return default
    if "S" in v:
        return v["S"]
    if "N" in v:
        return float(v["N"])
    if "BOOL" in v:
        return v["BOOL"]
    return default


def process(report_id: str):
    started = time.time()
    item = ddb.get_item(TableName=REPORTS_TABLE, Key={"reportId": {"S": report_id}}, ConsistentRead=True).get("Item")
    if not item:
        return
    status = _s(item, "status")
    if status not in OPEN_STATES:
        return  # already triaged or handled by a responder: idempotent no-op
    text = (_s(item, "originalText", "") or "").strip()
    transcript = (_s(item, "clientTranscript", "") or "").strip()
    full_text = "\n".join(t for t in (text, transcript) if t)
    life_threat = bool(_s(item, "lifeThreat", False))
    loc = item["location"]["M"]
    lat, lon = float(loc["lat"]["N"]), float(loc["lon"]["N"])
    people = _s(item, "peopleReported")
    photo_key = _s(item, "photoKey")

    # 1. understand
    language, text_en, lang_engine = understand(full_text)
    labels, moderation, image_bytes, image_format = [], [], None, None
    if photo_key:
        img = {"S3Object": {"Bucket": MEDIA_BUCKET, "Name": photo_key}}
        labels = [l["Name"] for l in rekognition.detect_labels(Image=img, MaxLabels=15, MinConfidence=70)["Labels"]]
        moderation = [m["Name"] for m in rekognition.detect_moderation_labels(Image=img, MinConfidence=80)["ModerationLabels"]]
        if not moderation:  # never forward flagged imagery to the model
            image_bytes = s3.get_object(Bucket=MEDIA_BUCKET, Key=photo_key)["Body"].read()
            image_format = "png" if photo_key.endswith(".png") else "jpeg"
    address = _reverse_geocode(lat, lon)

    # 2. guard (untrusted public input)
    try:
        guard = check_input(full_text, text_en if text_en != full_text else "")
    except ClientError as e:
        guard = {"intervened": False, "filters": [], "checked": False, "error": e.response["Error"]["Code"]}
    suspicious = guard.get("intervened", False)

    # 3. triage with graceful degradation
    triage, engine, meta = None, None, {}
    for model in (PRIMARY_MODEL, FALLBACK_MODEL):
        try:
            triage, meta = triage_report(text_en=text_en, original=full_text, language=language, life_threat=life_threat,
                                         labels=labels, image_bytes=image_bytes, image_format=image_format,
                                         address=address, model=model, hardened=True)
            engine = "nova-lite" if model == PRIMARY_MODEL else "nova-micro"
            break
        except ClientError as e:
            if e.response["Error"]["Code"] not in AI_BUSY:
                raise
    if triage is None:
        triage, engine = provisional_triage(full_text, life_threat, people), "rules"

    new_status = "PROVISIONAL" if engine == "rules" else "TRIAGED"
    needs_review = False
    if suspicious:
        # Guardrail flagged a prompt attack: never auto-dispatch on model output. A human reviews it.
        needs_review = True
        new_status = "REVIEW"
        triage = {**triage, "priority": "P1" if life_threat else "P3",
                  "rationale": "Guardrail flagged possible manipulation of the triage AI; held for human review. "
                               + (triage.get("rationale") or "")[:200]}

    reply_en = build_reply_en(triage["priority"], triage["category"], report_id[-6:])
    reply = localize(reply_en, language) if language != "en" else reply_en
    reply_audio = None
    if _s(item, "wantsAudio", True) and not suspicious:
        audio = synthesize(reply, language)
        if audio:
            reply_audio = f"replies/{report_id}.mp3"
            s3.put_object(Bucket=MEDIA_BUCKET, Key=reply_audio, Body=audio, ContentType="audio/mpeg")

    now_ms = int(time.time() * 1000)
    values = {
        ":st": {"S": new_status}, ":pr": {"S": triage["priority"]}, ":ca": {"S": triage["category"]},
        ":pc": {"N": str(int(triage.get("peopleCount") or 0))}, ":su": {"S": triage.get("summary") or ""},
        ":ra": {"S": triage.get("rationale") or ""}, ":ru": {"S": triage.get("recommendedUnit") or "none"},
        ":co": {"N": str(triage.get("confidence") or 0)}, ":vu": {"L": [{"S": v} for v in triage.get("vulnerable", [])]},
        ":hz": {"L": [{"S": h} for h in triage.get("hazards", [])]}, ":la": {"S": language}, ":le": {"S": lang_engine},
        ":te": {"S": text_en or ""}, ":ad": {"S": address or ""}, ":pl": {"L": [{"S": x} for x in labels]},
        ":ml": {"L": [{"S": x} for x in moderation]}, ":en": {"S": engine}, ":tm": {"S": meta.get("model", "rules")},
        ":tl": {"N": str(int(meta.get("latencyMs", 0)))}, ":ta": {"N": str(now_ms)}, ":rp": {"S": reply},
        ":re": {"S": reply_en}, ":nr": {"BOOL": needs_review}, ":gf": {"L": [{"S": f} for f in guard.get("filters", [])]},
        ":o1": {"S": "RECEIVED"}, ":o2": {"S": "PROVISIONAL"},
    }
    expr = ("SET #s=:st, priority=:pr, category=:ca, peopleCount=:pc, summary=:su, rationale=:ra, recommendedUnit=:ru, "
            "confidence=:co, vulnerable=:vu, hazards=:hz, #lang=:la, languageEngine=:le, textEn=:te, address=:ad, "
            "photoLabels=:pl, moderationLabels=:ml, triageEngine=:en, triageModel=:tm, triageLatencyMs=:tl, "
            "triagedAtMs=:ta, reply=:rp, replyEn=:re, needsReview=:nr, guardrailFilters=:gf")
    if reply_audio:
        expr += ", replyAudio=:au"
        values[":au"] = {"S": reply_audio}
    if engine == "rules":
        expr += ", provisionalAtMs=:ta"
    try:
        ddb.update_item(TableName=REPORTS_TABLE, Key={"reportId": {"S": report_id}}, UpdateExpression=expr,
                        ConditionExpression="#s IN (:o1, :o2)", ExpressionAttributeNames={"#s": "status", "#lang": "language"},
                        ExpressionAttributeValues=values)
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return  # a duplicate delivery or a responder got there first
        raise

    _metric(engine, triage["priority"], new_status, int((time.time() - started) * 1000),
            (now_ms - int(_s(item, "createdAtMs", now_ms))) / 1000, life_threat)

    # 5. route + alert (never auto-dispatch a report held for review)
    if new_status != "REVIEW":
        location.batch_evaluate_geofences(CollectionName=GEOFENCE_COLLECTION, DevicePositionUpdates=[{
            "DeviceId": report_id, "Position": [lon, lat], "SampleTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}])
        if triage["priority"] == "P1" and ALERT_TOPIC_ARN and engine != "rules":
            sns.publish(TopicArn=ALERT_TOPIC_ARN,
                        Subject=f"[FirstSignal P1] {triage['category'].replace('_', ' ')} - {address or 'unknown location'}"[:99],
                        Message=f"{triage['summary']}\nPeople: {triage.get('peopleCount')}\nWhy: {triage['rationale']}\n"
                                f"Location: {address} ({lat:.5f}, {lon:.5f})\nReport: {report_id}")


def _reverse_geocode(lat, lon):
    try:
        items = places.reverse_geocode(QueryPosition=[lon, lat], MaxResults=1)["ResultItems"]
        return (items[0].get("Address", {}).get("Label") or items[0].get("Title")) if items else None
    except Exception:  # noqa: BLE001
        return None


def _metric(engine, priority, status, worker_ms, queue_to_triage_s, life_threat):
    """CloudWatch Embedded Metric Format: no API calls, metrics extracted from the log line."""
    print(json.dumps({
        "_aws": {"Timestamp": int(time.time() * 1000), "CloudWatchMetrics": [{
            "Namespace": "FirstSignal", "Dimensions": [["Engine"], ["Lane"]],
            "Metrics": [{"Name": "Triaged", "Unit": "Count"}, {"Name": "TimeToTriage", "Unit": "Seconds"},
                        {"Name": "WorkerLatency", "Unit": "Milliseconds"}]}]},
        "Engine": engine, "Lane": "critical" if life_threat else "standard", "Priority": priority, "Status": status,
        "Triaged": 1, "TimeToTriage": queue_to_triage_s, "WorkerLatency": worker_ms}))
