"""Language detection + translation.

Uses Amazon Comprehend and Amazon Translate. If the account cannot call them (for example a new account
whose subscription to those services is not yet active), falls back to Amazon Nova Micro on Bedrock.
"""
import json
import os

import re

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

comprehend = boto3.client("comprehend")
translate = boto3.client("translate")
bedrock = boto3.client("bedrock-runtime", config=Config(retries={"mode": "adaptive", "max_attempts": 4}, read_timeout=20))

_EN_WORDS = re.compile(r"\b(the|and|is|are|we|my|our|in|on|of|to|please|help|water|need|house|people|can'?t|not)\b", re.I)


def looks_english(text: str) -> bool:
    """Cheap pre-check so plainly-English reports skip a model call (saves Bedrock quota during a surge)."""
    return text.isascii() and len(_EN_WORDS.findall(text)) >= 2
FALLBACK_MODEL = os.environ.get("LANGUAGE_MODEL", "us.amazon.nova-micro-v1:0")

_native_available = {"value": True}
_UNAVAILABLE = {"SubscriptionRequiredException", "AccessDeniedException", "UnrecognizedClientException"}

LANG_NAMES = {"en": "English", "es": "Spanish", "vi": "Vietnamese", "zh": "Chinese", "ar": "Arabic", "hi": "Hindi",
              "fr": "French", "pt": "Portuguese", "tr": "Turkish", "tl": "Tagalog", "ur": "Urdu", "ko": "Korean"}


def _native_off(err: ClientError) -> bool:
    if err.response.get("Error", {}).get("Code") in _UNAVAILABLE:
        _native_available["value"] = False
        return True
    return False


def understand(text: str) -> tuple[str, str, str]:
    """Return (language_code, english_text, engine)."""
    if not text.strip():
        return "en", text, "none"
    if looks_english(text):
        return "en", text, "heuristic"
    if _native_available["value"]:
        try:
            langs = comprehend.detect_dominant_language(Text=text[:4500])["Languages"]
            lang = langs[0]["LanguageCode"].split("-")[0] if langs else "en"
            text_en = text if lang == "en" else translate.translate_text(
                Text=text, SourceLanguageCode=lang, TargetLanguageCode="en")["TranslatedText"]
            return lang, text_en, "comprehend+translate"
        except ClientError as e:
            if not _native_off(e):
                raise
    resp = bedrock.converse(
        modelId=FALLBACK_MODEL,
        system=[{"text": "Detect the language of the user's message and translate it to English. Reply with JSON only: "
                         '{"lang": "<ISO 639-1 code>", "english": "<faithful translation, or the original if English>"}'}],
        messages=[{"role": "user", "content": [{"text": text[:4000]}]}],
        inferenceConfig={"maxTokens": 800, "temperature": 0},
    )
    raw = "".join(b.get("text", "") for b in resp["output"]["message"]["content"])
    data = json.loads(raw[raw.find("{"): raw.rfind("}") + 1])
    return (str(data.get("lang") or "en").lower()[:2], data.get("english") or text, "nova")


def to_language(text_en: str, language: str) -> str:
    if language in ("en", "", None):
        return text_en
    if _native_available["value"]:
        try:
            return translate.translate_text(Text=text_en, SourceLanguageCode="en",
                                            TargetLanguageCode=language)["TranslatedText"]
        except ClientError as e:
            if not _native_off(e):
                return text_en
    try:
        resp = bedrock.converse(
            modelId=FALLBACK_MODEL,
            system=[{"text": f"Translate the user's message into {LANG_NAMES.get(language, language)}. "
                             "Keep meaning exact, keep ids and numbers unchanged. Output only the translation."}],
            messages=[{"role": "user", "content": [{"text": text_en}]}],
            inferenceConfig={"maxTokens": 600, "temperature": 0},
        )
        return "".join(b.get("text", "") for b in resp["output"]["message"]["content"]).strip() or text_en
    except Exception:  # noqa: BLE001
        return text_en
