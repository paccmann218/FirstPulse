"""Generate synthetic disaster-scene photos with Amazon Nova Canvas (1 RPM quota -> paced).

All images are AI-generated and labelled synthetic in scenario/ATTRIBUTION.md.
Usage: uv run --no-project --with boto3 python scenario/gen_photos.py
"""
import base64
import json
import pathlib
import time

import boto3

OUT = pathlib.Path(__file__).parent / "photos"
OUT.mkdir(exist_ok=True)

PROMPTS = {
    "flood-street": "documentary photo, suburban Houston street flooded waist-deep after a hurricane, cars submerged, overcast sky, realistic, phone camera",
    "flood-house-roof": "documentary photo, family waving from the roof of a single-story house surrounded by brown floodwater, hurricane aftermath, realistic, phone camera, wide shot",
    "flood-interior": "phone photo inside a living room with floodwater up to the couch cushions, floating debris, dim light, realistic",
    "collapsed-building": "documentary photo, partially collapsed two-story apartment building after a storm, rubble on the street, realistic, overcast",
    "downed-powerline": "phone photo of a downed power line lying across a wet residential road, sparks warning, storm debris, realistic",
    "tree-on-car": "phone photo, large oak tree fallen onto a car and house after hurricane winds, realistic, daylight",
    "fire-smoke": "phone photo, house fire with thick black smoke in a residential neighborhood at dusk, realistic, from across the street",
    "shelter-crowd": "documentary photo, crowded emergency shelter in a convention center with cots and families, realistic",
    "boat-rescue": "documentary photo, volunteers in a small flat-bottom boat on a flooded street rescuing people, realistic, overcast",
    "road-washout": "phone photo of a road washed out by floodwater, broken asphalt edge, muddy torrent, realistic",
    "elderly-stranded": "phone photo, elderly man sitting on a staircase above rising floodwater inside a home, realistic, dim light",
    "car-stranded": "phone photo from inside a stalled car in rising floodwater on a highway underpass, water at the doors, realistic",
}

session = boto3.Session(profile_name="homesafe", region_name="us-east-1")
assert session.client("sts").get_caller_identity()["Account"] == "889081505556"
brt = session.client("bedrock-runtime")

for i, (name, prompt) in enumerate(PROMPTS.items()):
    dest = OUT / f"{name}.png"
    if dest.exists():
        print("skip", name)
        continue
    body = {
        "taskType": "TEXT_IMAGE",
        "textToImageParams": {"text": prompt, "negativeText": "text, watermark, logo, cartoon, illustration"},
        "imageGenerationConfig": {"numberOfImages": 1, "width": 1024, "height": 768, "cfgScale": 7.0, "seed": 42 + i, "quality": "standard"},
    }
    for attempt in range(6):
        try:
            r = brt.invoke_model(modelId="amazon.nova-canvas-v1:0", body=json.dumps(body))
            img = json.loads(r["body"].read())["images"][0]
            dest.write_bytes(base64.b64decode(img))
            print("ok", name, flush=True)
            break
        except brt.exceptions.ThrottlingException:
            time.sleep(20)
        except Exception as e:  # noqa: BLE001
            print("fail", name, type(e).__name__, str(e)[:200], flush=True)
            break
    time.sleep(62)  # 1 request/minute quota
print("done")
