"""POST /uploads — presigned S3 PUT URL for a photo or voice note."""
import json
import time
import uuid

from common import MEDIA_BUCKET, response, s3

ALLOWED = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "audio/webm": "webm", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav",
}


def handler(event, _context):
    body = json.loads(event.get("body") or "{}")
    content_type = (body.get("contentType") or "").split(";")[0].strip()
    ext = ALLOWED.get(content_type)
    if not ext:
        return response(400, {"message": f"contentType must be one of {sorted(ALLOWED)}"})
    kind = "photos" if content_type.startswith("image/") else "voice"
    key = f"uploads/{kind}/{time.strftime('%Y/%m/%d')}/{uuid.uuid4().hex}.{ext}"
    url = s3.generate_presigned_url("put_object", ExpiresIn=600,
                                    Params={"Bucket": MEDIA_BUCKET, "Key": key, "ContentType": content_type})
    return response(200, {"key": key, "url": url, "contentType": content_type})
