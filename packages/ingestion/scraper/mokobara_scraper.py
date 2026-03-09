"""
AdLab OSS — Mokobara Meta Ad Library Scraper

One-time data collection utility. Launches a browser so you can log into
Facebook, then scrapes Mokobara's active ads from the Meta Ad Library.

Output:
  ./mokobara_raw/          — downloaded images and videos
  ./mokobara_raw/ads_metadata.json — copy, CTA, and asset info per ad
  ./mokobara_test.zip      — ready to drop into AdLab ingestion
"""

import json
import os
import re
import shutil
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests
from playwright.sync_api import sync_playwright, Page, Locator

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

AD_LIBRARY_URL = (
    "https://www.facebook.com/ads/library/"
    "?active_status=active"
    "&ad_type=all"
    "&country=IN"
    "&is_targeted_country=false"
    "&media_type=all"
    "&q=Mokobara"
    "&search_type=keyword_unordered"
    "&sort_data[direction]=desc"
    "&sort_data[mode]=total_impressions"
)

OUTPUT_DIR = Path("./mokobara_raw")
ZIP_NAME = "mokobara_test"
SCROLL_COUNT = 8
SCROLL_DELAY = 2.0

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def sanitize_filename(url: str, index: int, ext: str) -> str:
    """Build a safe filename from a URL, falling back to index-based name."""
    parsed = urlparse(url)
    basename = os.path.basename(parsed.path)
    # Strip query params from the name
    basename = basename.split("?")[0]
    if not basename or len(basename) > 120:
        basename = f"asset_{index}{ext}"
    # Ensure correct extension
    if not basename.lower().endswith(ext):
        basename = f"{Path(basename).stem}{ext}"
    return f"{index:03d}_{basename}"


def download_file(url: str, dest: Path) -> bool:
    """Download a file from URL to dest. Returns True on success."""
    try:
        resp = requests.get(url, timeout=30, stream=True)
        resp.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in resp.iter_content(chunk_size=8192):
                f.write(chunk)
        return True
    except Exception as e:
        print(f"  [!] Failed to download {url[:80]}... — {e}")
        return False


# ---------------------------------------------------------------------------
# Extraction
# ---------------------------------------------------------------------------


def extract_ads(page: Page) -> list[dict]:
    """Extract ad data from all visible ad cards on the page."""

    ads: list[dict] = []

    # Ad cards are rendered inside divs with a specific role or class.
    # The Ad Library uses a fairly stable structure with each ad in a
    # container that has the ad body, media, and CTA.
    # We look for the outermost ad card wrapper.
    card_selectors = [
        "div[class*='_7jvw']",               # legacy class-based cards
        "div[role='article']",                # semantic role
        "div[class*='xrvj5dj']",             # newer layout class
    ]

    cards: list[Locator] = []
    for sel in card_selectors:
        found = page.locator(sel)
        if found.count() > 0:
            cards_loc = found
            print(f"  Found {found.count()} ad cards using selector: {sel}")
            break
    else:
        # Fallback: grab large content divs that look like ad containers
        # Each ad card typically contains an image and text block
        print("  [!] No cards matched known selectors, trying generic fallback...")
        cards_loc = page.locator("div._99s5")
        if cards_loc.count() == 0:
            # Ultimate fallback — grab any div containing an fbcdn image
            print("  [!] Using ultimate fallback: divs with fbcdn images")
            cards_loc = page.locator("div:has(img[src*='fbcdn'])")

    count = cards_loc.count()
    print(f"  Processing {count} ad cards...")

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
            # Advertiser name — usually in a span or strong near the top
            adv_el = card.locator("a[href*='facebook.com'] span, strong").first
            if adv_el.count() > 0:
                ad_data["advertiser"] = adv_el.inner_text(timeout=2000).strip()
        except Exception:
            ad_data["advertiser"] = "Mokobara"

        # Body copy — the main text block
        try:
            # Look for the longest text block inside the card
            text_els = card.locator("div[style*='webkit'], div[class*='x1lliihq'], span[class*='x1lliihq']")
            best_text = ""
            for t in range(min(text_els.count(), 10)):
                txt = text_els.nth(t).inner_text(timeout=1000).strip()
                if len(txt) > len(best_text):
                    best_text = txt
            if not best_text:
                # Broader fallback
                all_text = card.inner_text(timeout=3000)
                # Take the longest paragraph-like chunk
                paragraphs = [p.strip() for p in all_text.split("\n") if len(p.strip()) > 30]
                best_text = max(paragraphs, key=len) if paragraphs else ""
            ad_data["body_copy"] = best_text
        except Exception:
            pass

        # CTA button text
        try:
            cta_el = card.locator("a[class*='cta'], button, div[role='button']")
            for c in range(min(cta_el.count(), 5)):
                cta_text = cta_el.nth(c).inner_text(timeout=1000).strip()
                if cta_text and len(cta_text) < 40:
                    ad_data["cta_text"] = cta_text
                    break
        except Exception:
            pass

        # Image URLs — fbcdn-hosted images
        try:
            imgs = card.locator("img[src*='fbcdn']")
            for j in range(imgs.count()):
                src = imgs.nth(j).get_attribute("src", timeout=1000)
                if src and src not in ad_data["image_urls"]:
                    ad_data["image_urls"].append(src)
        except Exception:
            pass

        # Video URLs — video source tags or video[src]
        try:
            videos = card.locator("video[src], video source")
            for j in range(videos.count()):
                src = videos.nth(j).get_attribute("src", timeout=1000)
                if src and src not in ad_data["video_urls"]:
                    ad_data["video_urls"].append(src)
        except Exception:
            pass

        # Only keep cards that have at least some media or copy
        if ad_data["image_urls"] or ad_data["video_urls"] or ad_data["body_copy"]:
            ads.append(ad_data)

    return ads


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> None:
    print("=" * 60)
    print("AdLab OSS — Mokobara Meta Ad Library Scraper")
    print("=" * 60)

    # Prepare output directory
    if OUTPUT_DIR.exists():
        shutil.rmtree(OUTPUT_DIR)
    OUTPUT_DIR.mkdir(parents=True)

    with sync_playwright() as p:
        # Launch in non-headless mode so user can log in
        browser = p.chromium.launch(headless=False)
        context = browser.new_context(
            viewport={"width": 1440, "height": 900},
            user_agent=(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/122.0.0.0 Safari/537.36"
            ),
        )
        page = context.new_page()

        print(f"\nNavigating to Meta Ad Library...")
        page.goto(AD_LIBRARY_URL, wait_until="domcontentloaded", timeout=60000)

        print("\n" + "-" * 60)
        print("ACTION REQUIRED:")
        print("  1. Log into Facebook in the browser window that just opened")
        print("  2. Wait for the Ad Library page to fully load")
        print("  3. Come back here and press ENTER to start scraping")
        print("-" * 60)
        input("\nPress ENTER when ready... ")

        # Scroll to load more ads
        print(f"\nScrolling page {SCROLL_COUNT} times to load ads...")
        for i in range(SCROLL_COUNT):
            page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            print(f"  Scroll {i + 1}/{SCROLL_COUNT}")
            time.sleep(SCROLL_DELAY)

        # Scroll back to top for consistent extraction
        page.evaluate("window.scrollTo(0, 0)")
        time.sleep(1)

        # Extract ad data
        print("\nExtracting ads...")
        ads = extract_ads(page)
        print(f"\nFound {len(ads)} ads with content")

        browser.close()

    if not ads:
        print("\n[!] No ads found. The page structure may have changed.")
        print("    Try running again and make sure ads are visible before pressing Enter.")
        sys.exit(1)

    # Download assets
    print("\nDownloading assets...")
    total_images = 0
    total_videos = 0

    for ad in ads:
        idx = ad["index"]

        # Download images
        downloaded_images = []
        for j, url in enumerate(ad["image_urls"]):
            fname = sanitize_filename(url, idx * 100 + j, ".jpg")
            dest = OUTPUT_DIR / fname
            if download_file(url, dest):
                downloaded_images.append(fname)
                total_images += 1
        ad["downloaded_images"] = downloaded_images

        # Download videos
        downloaded_videos = []
        for j, url in enumerate(ad["video_urls"]):
            fname = sanitize_filename(url, idx * 100 + j, ".mp4")
            dest = OUTPUT_DIR / fname
            if download_file(url, dest):
                downloaded_videos.append(fname)
                total_videos += 1
        ad["downloaded_videos"] = downloaded_videos

    # Save metadata
    metadata_path = OUTPUT_DIR / "ads_metadata.json"
    # Strip raw URLs from the saved metadata (keep only filenames)
    clean_ads = []
    for ad in ads:
        clean_ads.append({
            "index": ad["index"],
            "advertiser": ad["advertiser"],
            "body_copy": ad["body_copy"],
            "cta_text": ad["cta_text"],
            "images": ad.get("downloaded_images", []),
            "videos": ad.get("downloaded_videos", []),
        })

    with open(metadata_path, "w", encoding="utf-8") as f:
        json.dump(clean_ads, f, indent=2, ensure_ascii=False)

    print(f"\nMetadata saved to {metadata_path}")

    # Zip the output
    zip_path = shutil.make_archive(ZIP_NAME, "zip", root_dir=".", base_dir=OUTPUT_DIR.name)
    print(f"Archive created: {zip_path}")

    # Summary
    print("\n" + "=" * 60)
    print("SUMMARY")
    print("=" * 60)
    print(f"  Ads collected : {len(ads)}")
    print(f"  Images        : {total_images}")
    print(f"  Videos        : {total_videos}")
    print(f"  Metadata      : {metadata_path}")
    print(f"  ZIP ready     : {zip_path}")
    print(f"\nDrop {zip_path} into AdLab's upload zone to start testing!")
    print("=" * 60)


if __name__ == "__main__":
    main()
