"""Citizen reply: vetted safety guidance, translated (Amazon Translate / Nova fallback) and voiced (Amazon Polly)."""
import boto3

from language import to_language

polly = boto3.client("polly")

PRIORITY_LABEL = {"P1": "IMMEDIATE", "P2": "URGENT", "P3": "SOON", "P4": "INFORMATION"}

# General guidance adapted from public preparedness advice (Ready.gov / Red Cross). Static on purpose:
# we never let the model improvise safety instructions for people in danger.
GUIDANCE = {
    "trapped": "Stay where rescuers can see you. Signal from a window or roof with a light or bright cloth. Do not go into the attic unless you can break out to the roof.",
    "rising_water": "Move to the highest floor. Do not walk or drive through floodwater. Six inches of moving water can knock you down.",
    "medical": "Keep the person still and warm. Press firmly on any bleeding. If they stop breathing, start CPR if you can.",
    "fire": "Get out and stay out. Stay low under smoke. Do not go back inside for belongings.",
    "structural_collapse": "Move away from damaged walls and windows. If trapped, tap on a pipe or wall so rescuers can hear you.",
    "downed_power_line": "Stay at least 35 feet away from downed lines and any water touching them.",
    "missing_person": "Share a recent photo and last known location with responders when they contact you.",
    "shelter_needed": "If it is safe to travel, the nearest open shelter will be shared with you. Bring medicines and documents.",
    "supplies_needed": "Your request is logged for supply teams. Save phone battery and stay tuned to local alerts.",
    "hazard_report": "Thank you. Keep away from the hazard and warn others nearby.",
    "other": "Stay safe and keep your phone charged. Responders may contact you for details.",
}

# Neural voices by language code. Languages without a Polly voice get a text-only reply.
VOICES = {
    "en": ("Joanna", "en-US"), "es": ("Lupe", "es-US"), "zh": ("Zhiyu", "cmn-CN"), "ar": ("Hala", "ar-AE"),
    "hi": ("Kajal", "hi-IN"), "fr": ("Lea", "fr-FR"), "pt": ("Camila", "pt-BR"), "tr": ("Burcu", "tr-TR"),
    "de": ("Vicki", "de-DE"), "it": ("Bianca", "it-IT"), "ja": ("Kazuha", "ja-JP"), "ko": ("Seoyeon", "ko-KR"),
}


def build_reply_en(priority: str, category: str, short_id: str) -> str:
    head = f"We received your report {short_id}. Priority: {PRIORITY_LABEL.get(priority, 'URGENT')}."
    if priority in ("P1", "P2"):
        head += " Rescue teams are being alerted now."
    else:
        head += " A responder will review it."
    return f"{head} {GUIDANCE.get(category, GUIDANCE['other'])}"


def localize(text_en: str, language: str) -> str:
    return to_language(text_en, language)


def synthesize(text: str, language: str) -> bytes | None:
    voice = VOICES.get(language)
    if not voice:
        return None
    resp = polly.synthesize_speech(Text=text, VoiceId=voice[0], LanguageCode=voice[1],
                                   Engine="neural", OutputFormat="mp3")
    return resp["AudioStream"].read()
