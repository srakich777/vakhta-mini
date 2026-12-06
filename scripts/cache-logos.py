"""Download the explicitly listed logo URLs and normalize raster files to WebP."""
import io
import json
import pathlib
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "logos"
OUT.mkdir(parents=True, exist_ok=True)
SOURCES = json.loads((ROOT / "scripts" / "logo-sources.json").read_text(encoding="utf-8"))
Image.MAX_IMAGE_PIXELS = 20_000_000

def download(entry):
    name, url = entry
    if not re.fullmatch(r"brand-\d{2}", name) or not url.startswith("https://"):
        return name, "invalid source"
    dest = OUT / (name + ".webp")
    if dest.exists():
        return name, "already cached"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "VakhtaLogoCache/1.0", "Accept": "image/*"})
        with urllib.request.urlopen(req, timeout=15) as response:
            if not response.geturl().startswith("https://"):
                raise ValueError("non-HTTPS redirect")
            raw = response.read(3_000_001)
        if len(raw) > 3_000_000:
            raise ValueError("oversized image")
        with Image.open(io.BytesIO(raw)) as im:
            if im.format not in {"PNG", "JPEG", "WEBP", "GIF", "ICO"}:
                raise ValueError("unsupported raster image")
            im = ImageOps.exif_transpose(im).convert("RGBA")
            im.thumbnail((192, 192), Image.Resampling.LANCZOS)
            if min(im.size) < 8:
                raise ValueError("image too small")
            buffer = io.BytesIO()
            im.save(buffer, "WEBP", lossless=True, method=6)
        dest.write_bytes(buffer.getvalue())
        return name, "cached"
    except Exception as exc:
        return name, "skipped: " + type(exc).__name__

with ThreadPoolExecutor(max_workers=6) as pool:
    results = list(pool.map(download, SOURCES.items()))
for name, status in results:
    print(name, status)
print("Local raster logos:", len(list(OUT.glob("brand-*.webp"))), "/", len(SOURCES))
