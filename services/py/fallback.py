"""Deterministic, multilingual rules-based PROVISIONAL triage used when the AI tier is throttled or unavailable.

It is deliberately conservative: anything that looks life-threatening becomes P1 so a human sees it first.
Provisional reports are re-triaged by the model automatically once Bedrock recovers (see retriage.py).
"""
import re

CRITICAL = [
    # English
    r"trapped", r"can'?t get out", r"not breathing", r"unconscious", r"bleeding", r"chest[- ]deep", r"drowning",
    r"on the roof", r"attic", r"collapsed? on", r"pinned", r"heart attack", r"fire", r"smoke",
    # Spanish
    r"atrapad", r"no respira", r"inconsciente", r"sangr", r"pecho", r"ático", r"techo", r"incendio", r"humo", r"ahog",
    # Vietnamese
    r"mắc kẹt", r"không ra được", r"không thở", r"mái nhà", r"gác mái", r"chảy máu",
    # Chinese
    r"被困", r"出不去", r"不呼吸", r"昏迷", r"流血", r"屋顶", r"着火",
    # Arabic
    r"محاصر", r"عالق", r"لا يتنفس", r"ينزف", r"حريق",
    # Hindi
    r"फंस", r"सांस नहीं", r"बेहोश", r"खून", r"आग",
]
URGENT = [r"insulin", r"insulina", r"dialysis", r"diálisis", r"oxygen", r"oxígeno", r"elderly", r"anciana?", r"baby", r"bebé",
          r"wheelchair", r"silla de ruedas", r"injur", r"herid", r"透析", r"胰岛素", r"oxy", r"lọc máu"]
CATEGORY_HINTS = [
    ("fire", [r"fire", r"smoke", r"incendio", r"humo", r"着火", r"حريق", r"आग"]),
    ("medical", [r"breath", r"respira", r"bleed", r"sangr", r"insulin", r"dialysis", r"diálisis", r"unconscious", r"thở", r"透析"]),
    ("structural_collapse", [r"collaps", r"roof .*fell", r"derrumb", r"sập", r"倒塌"]),
    ("trapped", [r"trapped", r"atrapad", r"mắc kẹt", r"被困", r"محاصر", r"फंस", r"attic", r"ático", r"gác mái"]),
    ("rising_water", [r"water", r"agua", r"flood", r"inund", r"nước", r"水", r"مياه", r"पानी"]),
    ("downed_power_line", [r"power line", r"cable", r"dây điện"]),
    ("shelter_needed", [r"shelter", r"refugio", r"evacuat", r"evacu", r"trú ẩn", r"ملجأ", r"आश्रय"]),
    ("supplies_needed", [r"need .*water", r"formula", r"batter", r"supplies", r"fórmula", r"pilas"]),
]


def provisional_triage(text: str, life_threat: bool, people: int | None) -> dict:
    t = (text or "").lower()
    critical = any(re.search(p, t) for p in CRITICAL)
    urgent = any(re.search(p, t) for p in URGENT)
    priority = "P1" if (life_threat or critical) else "P2" if urgent else "P3"
    category = next((c for c, pats in CATEGORY_HINTS if any(re.search(p, t) for p in pats)), "other")
    return {
        "priority": priority, "category": category, "peopleCount": int(people or 0), "vulnerable": [], "hazards": [],
        "summary": (text or "").strip().replace("\n", " ")[:160] or "Report received (no text)",
        "rationale": "Provisional rules-based triage while the AI tier is busy; will be re-triaged automatically.",
        "recommendedUnit": "water_rescue" if category in ("trapped", "rising_water") else "ems" if category == "medical" else "none",
        "confidence": 0.3,
    }
