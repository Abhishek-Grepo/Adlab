"""Asset classification and metadata extraction helpers."""

import os
from math import gcd
from typing import Optional

from PIL import Image

# ---------------------------------------------------------------------------
# Extension → AssetType mapping
# ---------------------------------------------------------------------------

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
VIDEO_EXTENSIONS = {".mp4", ".mov"}
COPY_EXTENSIONS = {".txt", ".md"}


def classify_asset(filename: str) -> Optional[str]:
    """Return an AssetType string based on the file extension.

    Returns None if the extension is not recognised.
    """
    ext = os.path.splitext(filename)[1].lower()
    if ext in IMAGE_EXTENSIONS:
        return "IMAGE"
    if ext in VIDEO_EXTENSIONS:
        return "VIDEO"
    if ext in COPY_EXTENSIONS:
        return "COPY"
    return None


# ---------------------------------------------------------------------------
# Metadata extraction
# ---------------------------------------------------------------------------

def extract_metadata(filepath: str, asset_type: str) -> dict:
    """Extract width, height, duration, and mime type for a given asset.

    For images, uses Pillow to read dimensions.
    For videos, dimensions are set to None (no ffprobe dependency).
    For copy files, everything is None.
    """
    ext = os.path.splitext(filepath)[1].lower()
    mime_map = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
        ".txt": "text/plain",
        ".md": "text/markdown",
    }
    mime_type = mime_map.get(ext, "application/octet-stream")

    width: Optional[int] = None
    height: Optional[int] = None
    duration_sec: Optional[float] = None

    if asset_type == "IMAGE":
        try:
            with Image.open(filepath) as img:
                width, height = img.size
        except Exception:
            pass

    # VIDEO: skip dimension extraction — no ffprobe
    # COPY: no dimensional metadata

    return {
        "mimeType": mime_type,
        "width": width,
        "height": height,
        "durationSec": duration_sec,
    }


# ---------------------------------------------------------------------------
# Aspect ratio detection
# ---------------------------------------------------------------------------

def detect_aspect_ratio(width: int, height: int) -> str:
    """Return a human-readable aspect ratio string.

    Common ratios are snapped to their canonical form:
    1:1, 9:16, 16:9, 4:5.  Otherwise the reduced ratio is returned.
    """
    if width <= 0 or height <= 0:
        return "unknown"

    divisor = gcd(width, height)
    w = width // divisor
    h = height // divisor

    # Snap to canonical ratios within tolerance
    known_ratios: list[tuple[float, str]] = [
        (1.0, "1:1"),
        (9.0 / 16.0, "9:16"),
        (16.0 / 9.0, "16:9"),
        (4.0 / 5.0, "4:5"),
    ]
    actual = width / height
    for ratio_val, label in known_ratios:
        if abs(actual - ratio_val) < 0.02:
            return label

    return f"{w}:{h}"
