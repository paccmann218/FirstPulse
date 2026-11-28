"""POST /reports — receive a citizen distress report, understand it, triage it, store it, alert, reply."""
import json
import os
import time
import uuid

import boto3

from botocore.exceptions import ClientError

from common import MEDIA_BUCKET, REPORTS_TABLE, ddb, new_report_id, now_iso, presign_get, response, s3, to_ddb
from language import understand
from reply import build_reply_en, localize, synthesize
from triage import triage_report

rekognition = boto3.client("rekognition")
transcribe = boto3.client("transcribe")
places = boto3.client("geo-places")
location = boto3.client("location")
sns = boto3.client("sns")

ALERT_TOPIC_ARN = os.environ.get("ALERT_TOPIC_ARN", "")
GEOFENCE_COLLECTION = os.environ.get("GEOFENCE_COLLECTION", "")
table = ddb.Table(REPORTS_TABLE)


def handler(event, _context):
    started = time.time()
    body = json.loads(event.get("body") or "{}")
    loc = body.get("location") or {}
    try:
        lat, lon = float(loc["lat"]), float(loc["lon"])
    except (KeyError, TypeError, ValueError):
        return response(400, {"message": "location.lat and location.lon are required"})

    report_id = new_report_id()
    text = (body.get("text") or "").strip()[:2000]
    photo_key = body.get("photoKey")
    audio_key = body.get("audioKey")
    life_threat = bool(body.get("lifeThreat"))

    # 1. Voice note -> text (Amazon Transcribe; the browser's on-device dictation is used when unavailable)
    transcript = (body.get("clientTranscript") or "").strip()[:2000] or None
    if audio_key:
        server_transcript = transcribe_audio(report_id, audio_key)
        transcript = server_transcript or transcript
    full_text = "\n".join(t for t in (text, transcript) if t)

    # 2. Language + translation (Amazon Comprehend + Amazon Translate, Amazon Nova fallback)
    language, text_en, language_engine = understand(full_text)

    # 3. Photo understanding (Amazon Rekognition)
    labels, moderation, image_bytes, image_format = [], [], None, None
    if photo_key:
        img_obj = {"S3Object": {"Bucket": MEDIA_BUCKET, "Name": photo_key}}
        labels = [l["Name"] for l in rekognition.detect_labels(Image=img_obj, MaxLabels=15, MinConfidence=70)["Labels"]]
        moderation = [m["Name"] for m in rekognition.detect_moderation_labels(Image=img_obj, MinConfidence=80)["ModerationLabels"]]
        obj = s3.get_object(Bucket=MEDIA_BUCKET, Key=photo_key)
        image_bytes = obj["Body"].read()
        image_format = "png" if photo_key.endswith(".png") else "jpeg"

    # 4. Where is it (Amazon Location Service, Places v2)
    address = reverse_geocode(lat, lon)

    # 5. Triage (Amazon Bedrock, Amazon Nova)
    triage, meta = triage_report(text_en=text_en, original=full_text, language=language, life_threat=life_threat,
                                 labels=labels, image_bytes=image_bytes, image_format=image_format, address=address)

    item = {
        "reportId": report_id,
        "clientReportId": body.get("clientReportId"),
        "createdAt": now_iso(),
        "createdAtMs": int(started * 1000),
        "triagedAtMs": int(time.time() * 1000),
        "status": "TRIAGED",
        "source": body.get("source", "web"),
        "runId": body.get("runId"),
        "scenarioId": body.get("scenarioId"),
        "lifeThreat": life_threat,
        "originalText": text,
        "transcript": transcript,
        "language": language,
        "languageEngine": language_engine,
        "textEn": text_en,
        "location": {"lat": lat, "lon": lon},
        "address": address,
        "photoKey": photo_key,
        "audioKey": audio_key,
        "photoLabels": labels,
        "moderationLabels": moderation,
        "triageModel": meta["model"],
        "triageLatencyMs": meta["latencyMs"],
        "contact": (body.get("contact") or "")[:80] or None,
        "peopleReported": body.get("peopleCount"),
        **triage,
    }
    table.put_item(Item=to_ddb(item))

    # 6. Route to the rescue team whose zone contains the report (geofence ENTER -> EventBridge -> notifier)
    location.batch_evaluate_geofences(
        CollectionName=GEOFENCE_COLLECTION,
        DevicePositionUpdates=[{"DeviceId": report_id, "Position": [lon, lat],
                                "SampleTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}],
    )

    # 7. Alert the duty officer for immediate threats (Amazon SNS)
    if triage["priority"] == "P1" and ALERT_TOPIC_ARN:
        sns.publish(TopicArn=ALERT_TOPIC_ARN,
                    Subject=f"[FirstSignal P1] {triage['category'].replace('_', ' ')} — {address or 'unknown location'}"[:99],
                    Message=f"{triage['summary']}\n\nPeople: {triage['peopleCount']}\nWhy: {triage['rationale']}\n"
                            f"Location: {address} ({lat:.5f}, {lon:.5f})\nReport: {report_id}")

    # 8. Reply in the citizen's own language, spoken and written (Amazon Translate + Amazon Polly)
    reply_en = build_reply_en(triage["priority"], triage["category"], report_id[-6:])
    reply_text = localize(reply_en, language)
    reply_audio_url = None
    audio = synthesize(reply_text, language) if body.get("wantsAudio", True) else None
    if audio:
        key = f"replies/{report_id}.mp3"
        s3.put_object(Bucket=MEDIA_BUCKET, Key=key, Body=audio, ContentType="audio/mpeg")
        reply_audio_url = presign_get(key)

    return response(200, {
        "reportId": report_id,
        "priority": triage["priority"],
        "category": triage["category"],
        "summary": triage["summary"],
        "language": language,
        "reply": reply_text,
        "replyEn": reply_en,
        "replyAudioUrl": reply_audio_url,
        "address": address,
        "elapsedMs": int((time.time() - started) * 1000),
    })


def reverse_geocode(lat: float, lon: float) -> str | None:
    try:
        items = places.reverse_geocode(QueryPosition=[lon, lat], MaxResults=1)["ResultItems"]
        if not items:
            return None
        addr = items[0].get("Address", {})
        return addr.get("Label") or items[0].get("Title")
    except Exception:  # noqa: BLE001 - address is nice-to-have
        return None


_transcribe_available = {"value": True}


def transcribe_audio(report_id: str, audio_key: str) -> str | None:
    if not _transcribe_available["value"]:
        return None
    job = f"fs-{report_id}-{uuid.uuid4().hex[:6]}"
    fmt = audio_key.rsplit(".", 1)[-1].lower()
    fmt = {"m4a": "mp4", "weba": "webm"}.get(fmt, fmt)
    try:
        transcribe.start_transcription_job(
            TranscriptionJobName=job,
            Media={"MediaFileUri": f"s3://{MEDIA_BUCKET}/{audio_key}"},
            MediaFormat=fmt if fmt in ("mp3", "mp4", "wav", "flac", "ogg", "amr", "webm") else "mp3",
            IdentifyLanguage=True,
            LanguageOptions=["en-US", "es-US", "vi-VN", "zh-CN", "ar-SA", "hi-IN"],
            OutputBucketName=MEDIA_BUCKET,
            OutputKey=f"transcripts/{job}.json",
        )
    except ClientError as e:
        if e.response["Error"]["Code"] in ("SubscriptionRequiredException", "AccessDeniedException"):
            _transcribe_available["value"] = False
            return None
        raise
    while True:
        j = transcribe.get_transcription_job(TranscriptionJobName=job)["TranscriptionJob"]
        if j["TranscriptionJobStatus"] == "COMPLETED":
            break
        if j["TranscriptionJobStatus"] == "FAILED":
            return None
        time.sleep(1)
    out = json.loads(s3.get_object(Bucket=MEDIA_BUCKET, Key=f"transcripts/{job}.json")["Body"].read())
    return out["results"]["transcripts"][0]["transcript"] if out["results"]["transcripts"] else None
