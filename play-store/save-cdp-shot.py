#!/usr/bin/env python3
"""Save the newest CDP Page.captureScreenshot JSON as a Play Store PNG."""
import glob
import io
import json
import sys
from pathlib import Path

from PIL import Image

src = max(
    glob.glob(
        str(
            Path.home()
            / ".cursor/browser-logs/cdp-response-Page.captureScreenshot-*.json"
        )
    )
)
out = Path(sys.argv[1])
w, h = map(int, sys.argv[2].split("x"))
raw = json.loads(Path(src).read_text())
img = Image.open(io.BytesIO(base64_decode := __import__("base64").b64decode(raw["data"])))
print(src, img.size)
img = img.convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
out.parent.mkdir(parents=True, exist_ok=True)
img.save(out, "PNG")
print("saved", out, img.size, out.stat().st_size)
