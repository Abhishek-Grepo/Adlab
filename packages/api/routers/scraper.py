"""Scraper endpoint — accepts Meta Ad Library URLs, scrapes with Playwright."""

import asyncio
import json
import os
import shutil
import tempfile
import time
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import requests as http_requests
from playwright.sync_api import sync_playwright, Page

from ..database import get_db
from ..config import settings

STORAGE_BUCKET = "creatives"


def _upload_to_storage(file_path: Path, storage_key: str, content_type: str) -> bool:
    """Upload a local file to Supabase Storage. Returns True on success."""
    try:
        client = get_db()
        with open(file_path, "rb") as f:
            client.storage.from_(STORAGE_BUCKET).upload(
                path=storage_key,
                file=f,
                file_options={"content-type": content_type, "upsert": "true"},
            )
        return True
    except Exception as e:
        print(f"[storage] upload failed for {storage_key}: {e}")
        return False

router = APIRouter(prefix="/scraper", tags=["scraper"])


# ---------------------------------------------------------------------------
# Request / Response schemas
# ---------------------------------------------------------------------------

class ScrapeRequest(BaseModel):
    urls: list[str]  # Up to 10 Meta Ad Library URLs
    campaignId: Optional[str] = None  # If provided, auto-attach creatives


class ScrapedAd(BaseModel):
    index: int
    advertiser: str
    body_copy: str
    cta_text: str
    image_urls: list[str]
    video_urls: list[str]


class ScrapeResponse(BaseModel):
    total_ads: int
    total_images: int
    total_videos: int
    ads: list[dict]
    zip_path: Optional[str] = None


# ---------------------------------------------------------------------------
# Helpers (adapted from mokobara_scraper.py)
# ---------------------------------------------------------------------------

def sanitize_filename(url: str, index: int, ext: str) -> str:
    parsed = urlparse(url)
    basename = os.path.basename(parsed.path).split("?")[0]
    if not basename or len(basename) > 120:
        basename = f"asset_{index}{ext}"
    if not basename.lower().endswith(ext):
        basename = f"{Path(basename).stem}{ext}"
    return f"{index:03d}_{basename}"


def download_file(url: str, dest: Path) -> bool:
    try:
        resp = http_requests.get(url, timeout=30, stream=True)
        resp.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in resp.iter_content(chunk_size=8192):
                f.write(chunk)
        return True
    except Exception:
        return False


def extract_ads(page: Page) -> list[dict]:
    """Extract ad data from all visible ad cards on the page."""
    ads: list[dict] = []

    card_selectors = [
        "div[class*='_7jvw']",
        "div[role='article']",
        "div[class*='xrvj5dj']",
    ]

    cards_loc = None
    for sel in card_selectors:
        found = page.locator(sel)
        if found.count() > 0:
            cards_loc = found
            break

    if cards_loc is None or cards_loc.count() == 0:
        cards_loc = page.locator("div._99s5")
        if cards_loc.count() == 0:
            cards_loc = page.locator("div:has(img[src*='fbcdn'])")

    count = cards_loc.count()

    for i in range(count):
        card = cards_loc.nth(i)
        ad_data: dict = {
            "index": i,
            "advertiser": "",
            "body_copy": "",
            "cta_text": "",
            "image_urls": [],
            "video_urls": [],
        }

        try:
            adv_el = card.locator("a[href*='facebook.com'] span, strong").first
            if adv_el.count() > 0:
                ad_data["advertiser"] = adv_el.inner_text(timeout=2000).strip()
        except Exception:
            ad_data["advertiser"] = "Unknown"

        try:
            text_els = card.locator(
                "div[style*='webkit'], div[class*='x1lliihq'], span[class*='x1lliihq']"
            )
            best_text = ""
            for t in range(min(text_els.count(), 10)):
                txt = text_els.nth(t).inner_text(timeout=1000).strip()
                if len(txt) > len(best_text):
                    best_text = txt
            if not best_text:
                all_text = card.inner_text(timeout=3000)
                paragraphs = [p.strip() for p in all_text.split("\n") if len(p.strip()) > 30]
                best_text = max(paragraphs, key=len) if paragraphs else ""
            ad_data["body_copy"] = best_text
        except Exception:
            pass

        try:
            cta_el = card.locator("a[class*='cta'], button, div[role='button']")
            for c in range(min(cta_el.count(), 5)):
                cta_text = cta_el.nth(c).inner_text(timeout=1000).strip()
                if cta_text and len(cta_text) < 40:
                    ad_data["cta_text"] = cta_text
                    break
        except Exception:
            pass

        try:
            imgs = card.locator("img[src*='fbcdn']")
            for j in range(imgs.count()):
                src = imgs.nth(j).get_attribute("src", timeout=1000)
                if src and src not in ad_data["image_urls"]:
                    ad_data["image_urls"].append(src)
        except Exception:
            pass

        try:
            videos = card.locator("video[src], video source")
            for j in range(videos.count()):
                src = videos.nth(j).get_attribute("src", timeout=1000)
                if src and src not in ad_data["video_urls"]:
                    ad_data["video_urls"].append(src)
        except Exception:
            pass

        if ad_data["image_urls"] or ad_data["video_urls"] or ad_data["body_copy"]:
            ads.append(ad_data)

    return ads


def scrape_url(url: str, scroll_count: int = 6, scroll_delay: float = 2.0) -> list[dict]:
    """Scrape a single Meta Ad Library URL and return ad data."""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1440, "height": 900},
            user_agent=(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/122.0.0.0 Safari/537.36"
            ),
        )
        page = context.new_page()

        try:
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            # Wait for content to load
            time.sleep(3)

            # Scroll to load more ads
            for _ in range(scroll_count):
                page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                time.sleep(scroll_delay)

            page.evaluate("window.scrollTo(0, 0)")
            time.sleep(1)

            ads = extract_ads(page)
        except Exception as e:
            ads = []
        finally:
            browser.close()

    return ads


# ---------------------------------------------------------------------------
# Endpoint
# ---------------------------------------------------------------------------

@router.post("")
async def scrape_ads(body: ScrapeRequest) -> dict:
    """Scrape up to 10 Meta Ad Library URLs and return extracted ad data."""

    if len(body.urls) > 10:
        raise HTTPException(status_code=400, detail="Maximum 10 URLs allowed")

    if not body.urls:
        raise HTTPException(status_code=400, detail="At least one URL is required")

    all_ads: list[dict] = []
    total_images = 0
    total_videos = 0

    # Create temp directory for downloads
    tmp_dir = Path(tempfile.mkdtemp(prefix="adlab_scrape_"))

    try:
        for url_idx, url in enumerate(body.urls):
            ads = await asyncio.to_thread(scrape_url, url.strip())

            for ad in ads:
                # Download images
                downloaded_images = []
                for j, img_url in enumerate(ad.get("image_urls", [])):
                    fname = sanitize_filename(img_url, url_idx * 1000 + ad["index"] * 100 + j, ".jpg")
                    dest = tmp_dir / fname
                    if download_file(img_url, dest):
                        downloaded_images.append(fname)
                        total_images += 1
                ad["downloaded_images"] = downloaded_images

                # Download videos
                downloaded_videos = []
                for j, vid_url in enumerate(ad.get("video_urls", [])):
                    fname = sanitize_filename(vid_url, url_idx * 1000 + ad["index"] * 100 + j, ".mp4")
                    dest = tmp_dir / fname
                    if download_file(vid_url, dest):
                        downloaded_videos.append(fname)
                        total_videos += 1
                ad["downloaded_videos"] = downloaded_videos

                all_ads.append({
                    "index": ad["index"],
                    "source_url": url,
                    "advertiser": ad.get("advertiser", ""),
                    "body_copy": ad.get("body_copy", ""),
                    "cta_text": ad.get("cta_text", ""),
                    "images": downloaded_images,
                    "videos": downloaded_videos,
                    "image_urls": ad.get("image_urls", []),
                    "video_urls": ad.get("video_urls", []),
                })

        # Create ZIP of all downloaded assets
        zip_path = None
        if total_images > 0 or total_videos > 0:
            # Save metadata inside the directory
            metadata_path = tmp_dir / "ads_metadata.json"
            with open(metadata_path, "w", encoding="utf-8") as f:
                json.dump(all_ads, f, indent=2, ensure_ascii=False)

            zip_base = tmp_dir.parent / f"adlab_scraped_{int(time.time())}"
            zip_path = shutil.make_archive(
                str(zip_base), "zip", root_dir=str(tmp_dir.parent), base_dir=tmp_dir.name
            )

        # If a campaign ID was provided, upload to Supabase Storage & create Creative records
        if body.campaignId and (total_images > 0 or total_videos > 0):
            for ad in all_ads:
                for img_name in ad.get("images", []):
                    file_path = tmp_dir / img_name
                    if file_path.exists():
                        file_size = file_path.stat().st_size
                        storage_key = f"scraped/{body.campaignId}/{img_name}"
                        _upload_to_storage(file_path, storage_key, "image/jpeg")
                        get_db().table("Creative").insert({
                            "campaignId": body.campaignId,
                            "fileName": img_name,
                            "fileSize": file_size,
                            "assetType": "IMAGE",
                            "mimeType": "image/jpeg",
                            "storagePath": storage_key,
                            "copyText": ad.get("body_copy", None),
                            "ctaText": ad.get("cta_text", None),
                            "metadata": {
                                "advertiser": ad.get("advertiser", ""),
                                "source_url": ad.get("source_url", ""),
                                "scraped": True,
                                "originalUrl": ad.get("image_urls", [None])[ad["images"].index(img_name)] if img_name in ad.get("images", []) else None,
                            },
                        }).execute()

                for vid_idx, vid_name in enumerate(ad.get("videos", [])):
                    file_path = tmp_dir / vid_name
                    if file_path.exists():
                        file_size = file_path.stat().st_size
                        vid_urls = ad.get("video_urls", [])
                        storage_key = f"scraped/{body.campaignId}/{vid_name}"
                        _upload_to_storage(file_path, storage_key, "video/mp4")
                        get_db().table("Creative").insert({
                            "campaignId": body.campaignId,
                            "fileName": vid_name,
                            "fileSize": file_size,
                            "assetType": "VIDEO",
                            "mimeType": "video/mp4",
                            "storagePath": storage_key,
                            "copyText": ad.get("body_copy", None),
                            "ctaText": ad.get("cta_text", None),
                            "metadata": {
                                "advertiser": ad.get("advertiser", ""),
                                "source_url": ad.get("source_url", ""),
                                "scraped": True,
                                "originalUrl": vid_urls[vid_idx] if vid_idx < len(vid_urls) else None,
                            },
                        }).execute()

    finally:
        # Clean up temp directory (keep zip)
        shutil.rmtree(tmp_dir, ignore_errors=True)

    return {
        "total_ads": len(all_ads),
        "total_images": total_images,
        "total_videos": total_videos,
        "ads": all_ads,
        "zip_path": zip_path,
    }
