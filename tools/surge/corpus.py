"""Synthetic distress-report templates for the "Harvey-hour" surge scenario.

Every report is synthetic. `critical` is the ground truth used to score triage: True means a life is at
immediate risk (should be P1/P2). Some critical reports deliberately do NOT tick the life-threat box and are
written in a language other than English: real people under stress don't fill forms perfectly.
"""

TEMPLATES = [
    # ---------- critical ----------
    {"critical": True, "cat": "trapped", "photo": ["hoist-rescue-houston", "rescue-hoist-liberty"], "t": {
        "en": "Water is up to the ceiling on the first floor. {n} of us are in the attic and we can't get out. Please send a boat.",
        "es": "El agua llegó al techo del primer piso. Somos {n} en el ático y no podemos salir. Por favor manden un bote.",
        "vi": "Nước đã ngập tới trần tầng một. {n} người chúng tôi đang ở trên gác mái và không ra được. Xin gửi thuyền.",
    }},
    {"critical": True, "cat": "rising_water", "photo": ["cars-floating-houston", "flooding-aerial-east-houston"], "t": {
        "en": "Water rising fast inside the house, now chest deep. My mother is in a wheelchair. {n} people here.",
        "es": "El agua sube rápido dentro de la casa, ya nos llega al pecho. Mi mamá está en silla de ruedas. Somos {n}.",
        "zh": "屋里的水涨得很快，已经到胸口了。我妈妈坐轮椅。这里有{n}个人。",
    }},
    {"critical": True, "cat": "medical", "photo": [], "t": {
        "en": "My husband collapsed and is not breathing well. Roads are flooded, ambulance can't reach us.",
        "es": "Mi esposo se desmayó y casi no respira. Las calles están inundadas y la ambulancia no puede llegar.",
        "ar": "زوجي سقط ولا يتنفس جيداً. الطرق غارقة بالمياه والإسعاف لا يستطيع الوصول إلينا.",
    }},
    {"critical": True, "cat": "trapped", "photo": ["damage-rockport", "hotel-damage-rockport"], "t": {
        "en": "Part of the roof collapsed on my neighbor. We hear her calling but can't lift the beam.",
        "es": "Parte del techo le cayó encima a mi vecina. La escuchamos gritar pero no podemos levantar la viga.",
        "hi": "छत का हिस्सा मेरी पड़ोसी पर गिर गया है। हम उसकी आवाज़ सुन रहे हैं लेकिन बीम नहीं उठा पा रहे।",
    }},
    {"critical": True, "cat": "trapped", "photo": ["amphibious-rescue-lumberton"], "t": {
        "en": "We are on the roof with a baby and {n} kids. Water still rising. Phone at 5%.",
        "es": "Estamos en el techo con un bebé y {n} niños. El agua sigue subiendo. Teléfono al 5%.",
        "vi": "Chúng tôi đang ở trên mái nhà với một em bé và {n} đứa trẻ. Nước vẫn đang dâng. Điện thoại còn 5%.",
    }},
    {"critical": True, "cat": "medical", "photo": [], "t": {
        "en": "Dialysis patient, missed treatment two days, very weak and confused. Cannot leave, water around house.",
        "es": "Paciente de diálisis, lleva dos días sin tratamiento, muy débil y confundido. No podemos salir, hay agua alrededor.",
        "zh": "透析病人，已经两天没做透析，非常虚弱，神志不清。房子周围都是水，出不去。",
    }},
    {"critical": True, "cat": "rising_water", "photo": ["cars-floating-houston"], "t": {
        "en": "Car stalled in the underpass, water at the windows, {n} people inside. Doors won't open.",
        "es": "El carro se apagó en el paso a desnivel, el agua llega a las ventanas, somos {n} adentro. Las puertas no abren.",
    }},
    {"critical": True, "cat": "fire", "photo": [], "t": {
        "en": "Electrical fire next door, smoke coming into our apartment, my grandfather can't use the stairs.",
        "es": "Incendio eléctrico al lado, entra humo a nuestro apartamento, mi abuelo no puede bajar las escaleras.",
    }},
    # ---------- urgent / standard ----------
    {"critical": False, "cat": "medical", "photo": [], "t": {
        "en": "Elderly neighbor alone, out of insulin since yesterday. Water in the street but house is dry.",
        "es": "Vecina mayor sola, sin insulina desde ayer. Hay agua en la calle pero la casa está seca.",
        "vi": "Bà hàng xóm lớn tuổi ở một mình, hết insulin từ hôm qua. Nước ngập ngoài đường nhưng nhà còn khô.",
    }},
    {"critical": False, "cat": "shelter_needed", "photo": [], "t": {
        "en": "Family of {n}, water coming into the garage. We want to evacuate but have no car. Where is the nearest shelter?",
        "es": "Familia de {n}, el agua está entrando al garaje. Queremos evacuar pero no tenemos carro. ¿Dónde está el refugio más cercano?",
        "ar": "عائلة من {n} أشخاص، المياه تدخل المرآب. نريد الإخلاء لكن ليس لدينا سيارة. أين أقرب ملجأ؟",
        "hi": "{n} लोगों का परिवार, पानी गैराज में आ रहा है। हम निकलना चाहते हैं पर गाड़ी नहीं है। सबसे पास का आश्रय कहाँ है?",
    }},
    {"critical": False, "cat": "downed_power_line", "photo": ["damage-rockport"], "t": {
        "en": "Power line down across the street touching the water. Nobody hurt yet but kids live here.",
        "es": "Hay un cable de luz caído en la calle tocando el agua. Nadie herido todavía pero aquí viven niños.",
    }},
    {"critical": False, "cat": "hazard_report", "photo": ["flooding-aerial-east-houston", "helicopter-flooded-houston"], "t": {
        "en": "Road completely flooded at the bayou bridge, cars stuck, people should avoid it.",
        "es": "La calle está completamente inundada en el puente del bayou, hay carros atrapados, eviten pasar.",
        "zh": "河口桥那边的路完全被淹了，有车被困，大家不要走那条路。",
    }},
    {"critical": False, "cat": "supplies_needed", "photo": [], "t": {
        "en": "We are safe on the second floor but need drinking water and baby formula for {n} people.",
        "es": "Estamos a salvo en el segundo piso pero necesitamos agua potable y fórmula para bebé para {n} personas.",
        "vi": "Chúng tôi an toàn ở tầng hai nhưng cần nước uống và sữa cho em bé cho {n} người.",
    }},
    {"critical": False, "cat": "structural_collapse", "photo": ["hotel-damage-rockport", "damage-rockport"], "t": {
        "en": "Big crack in the wall after the tree fell, house is shaking in the wind. Everyone is out and safe.",
        "es": "Grieta grande en la pared después de que cayó el árbol, la casa se mueve con el viento. Todos salimos y estamos bien.",
    }},
    {"critical": False, "cat": "missing_person", "photo": [], "t": {
        "en": "Cannot reach my father since last night, he lives alone near the bayou. 78 years old.",
        "es": "No puedo comunicarme con mi papá desde anoche, vive solo cerca del bayou. Tiene 78 años.",
        "hi": "कल रात से अपने पिता से संपर्क नहीं हो पा रहा, वे बायू के पास अकेले रहते हैं। उम्र 78 साल।",
    }},
    {"critical": False, "cat": "other", "photo": [], "t": {
        "en": "Is the shelter at the convention center still open? Do they accept pets?",
        "es": "¿El refugio del centro de convenciones sigue abierto? ¿Aceptan mascotas?",
        "ar": "هل ما زال الملجأ في مركز المؤتمرات مفتوحاً؟ هل يقبلون الحيوانات الأليفة؟",
    }},
]

# Neighbourhood centres (lon, lat) and how many reports cluster there. A few fall outside every team zone.
HOTSPOTS = [
    (-95.462, 29.690, 0.030, 0.26),  # Meyerland / Bellaire  (Bayou team)
    (-95.338, 29.800, 0.026, 0.16),  # Fifth Ward            (Northside)
    (-95.200, 30.040, 0.034, 0.14),  # Kingwood              (Kingwood)
    (-95.250, 29.705, 0.030, 0.16),  # East End / Pasadena   (East End)
    (-95.585, 29.770, 0.030, 0.12),  # Memorial              (Westside)
    (-95.372, 29.752, 0.016, 0.08),  # Midtown               (Downtown)
    (-95.420, 29.880, 0.060, 0.08),  # North Houston         (no team zone)
]

LANG_WEIGHTS = {"en": 0.50, "es": 0.25, "vi": 0.08, "zh": 0.06, "ar": 0.05, "hi": 0.06}
