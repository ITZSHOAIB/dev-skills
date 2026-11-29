# Kokoro speech worker for server.mjs: loads the model once, then reads one
# JSON request per stdin line ({"text", "out"}) and answers "ok" or "err <why>".
import json, os, sys, wave
import numpy as np
from kokoro_onnx import Kokoro

models = os.environ.get("KOKORO_DIR", os.path.join(os.path.expanduser("~"), ".cache", "kokoro-onnx"))
voice = os.environ.get("HANDS_FREE_VOICE", "af_heart")
kokoro = Kokoro(os.path.join(models, "kokoro-v1.0.onnx"), os.path.join(models, "voices-v1.0.bin"))
print("ready", flush=True)

for line in sys.stdin:
    try:
        req = json.loads(line)
        samples, rate = kokoro.create(req["text"], voice=voice, speed=1.0, lang="en-us")
        tmp = req["out"] + ".tmp"
        with wave.open(tmp, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(rate)
            w.writeframes((np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes())
        os.replace(tmp, req["out"])
        print("ok", flush=True)
    except Exception as e:
        print("err", str(e).replace("\n", " "), flush=True)
