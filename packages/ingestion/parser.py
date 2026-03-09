"""ZIP ingestion — extract, classify, and build Creative dicts."""

import os
import tempfile
import zipfile
from typing import Optional

from .classifier import classify_asset, extract_metadata, detect_aspect_ratio


def _read_copy_text(filepath: str) -> Optional[str]:
    """Attempt to read the contents of a text/markdown file."""
    try:
        with open(filepath, "r", encoding="utf-8", errors="replace") as f:
            return f.read().strip() or None
    except Exception:
        return None


def _copy_from_filename(filename: str) -> Optional[str]:
    """Try to derive ad copy from the filename (minus extension).

    Only returns a value if the name looks like it contains copy
    (has spaces or underscores suggesting a sentence).
    """
    stem = os.path.splitext(filename)[0]
    cleaned = stem.replace("_", " ").replace("-", " ").strip()
    # Heuristic: if it has at least two words, treat as copy
    if len(cleaned.split()) >= 2:
        return cleaned
    return None


def ingest_zip(
    zip_path: str,
    campaign_id: str,
    storage_base: str,
) -> list[dict]:
    """Parse a ZIP archive and return a list of Creative dicts.

    Each dict contains all fields needed to create a Creative record via
    Prisma (without ``id`` — that is assigned on DB insert).

    Parameters
    ----------
    zip_path:
        Absolute path to the uploaded ZIP file.
    campaign_id:
        The campaign these assets belong to.
    storage_base:
        Root storage directory / prefix for building ``storagePath``.

    Returns
    -------
    list[dict]
        One dict per valid asset found in the archive.
    """
    creatives: list[dict] = []

    with tempfile.TemporaryDirectory() as tmp_dir:
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(tmp_dir)

        for dirpath, _dirnames, filenames in os.walk(tmp_dir):
            for filename in filenames:
                # Skip hidden files and macOS resource forks
                if filename.startswith(".") or "__MACOSX" in dirpath:
                    continue

                filepath = os.path.join(dirpath, filename)

                asset_type = classify_asset(filename)
                if asset_type is None:
                    continue  # unsupported file type

                file_size = os.path.getsize(filepath)
                metadata = extract_metadata(filepath, asset_type)

                storage_path = f"{storage_base}/{campaign_id}/{filename}"

                # Copy text extraction
                copy_text: Optional[str] = None
                if asset_type == "COPY":
                    copy_text = _read_copy_text(filepath)
                else:
                    copy_text = _copy_from_filename(filename)

                # Build aspect ratio for images
                aspect_ratio: Optional[str] = None
                if metadata["width"] and metadata["height"]:
                    aspect_ratio = detect_aspect_ratio(
                        metadata["width"], metadata["height"]
                    )

                creative_dict: dict = {
                    "campaignId": campaign_id,
                    "fileName": filename,
                    "fileSize": file_size,
                    "assetType": asset_type,
                    "mimeType": metadata["mimeType"],
                    "storagePath": storage_path,
                    "width": metadata["width"],
                    "height": metadata["height"],
                    "durationSec": metadata["durationSec"],
                    "copyText": copy_text,
                    "metadata": {
                        "aspectRatio": aspect_ratio,
                    },
                }
                creatives.append(creative_dict)

    return creatives
