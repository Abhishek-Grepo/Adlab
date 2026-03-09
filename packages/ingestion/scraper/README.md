# Mokobara Ad Library Scraper

One-time data collection utility that scrapes Mokobara's active ads from the Meta Ad Library. **Not part of the core AdLab pipeline** — this is a standalone script to generate test data.

## Setup

```bash
cd packages/ingestion/scraper
pip install -r requirements.txt
playwright install chromium
```

## Usage

```bash
python mokobara_scraper.py
```

1. A Chromium browser window will open and navigate to the Meta Ad Library
2. **Log into Facebook** in that browser window (required to see full ad content)
3. Wait for the Ad Library page to fully load with Mokobara's ads visible
4. Switch back to the terminal and **press Enter** to start scraping
5. The scraper will scroll the page, extract ads, download assets, and create a ZIP

## Output

```
./mokobara_raw/              — downloaded images and videos
./mokobara_raw/ads_metadata.json — ad copy, CTA text, and filenames
./mokobara_test.zip          — ready to upload into AdLab
```

## Next Step

Drop `mokobara_test.zip` into AdLab's creative upload zone (or use the API):

```bash
curl -X POST http://localhost:8000/api/v1/campaigns/{id}/creatives/upload \
  -F "file=@mokobara_test.zip"
```
