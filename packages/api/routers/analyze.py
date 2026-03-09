"""Creative analysis — vision descriptions (Claude) and video transcripts (Whisper)."""

import base64
import json
import logging
import os
import subprocess
import tempfile
from pathlib import Path

import anthropic
import requests as http_requests
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from ..database import get_db
from ..config import settings

logger = logging.getLogger(__name__)

router = APIRouter(tags=["analyze"])

VISION_MODEL = "claude-sonnet-4-20250514"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _fetch_creative_bytes(creative: dict) -> bytes | None:
    """Download a creative file from Supabase Storage and return raw bytes."""
    storage_path = creative.get("storagePath", "")
    if not storage_path:
        return None

    try:
        db = get_db()
        # Get a signed URL (valid 60s)
        res = db.storage.from_("creatives").create_signed_url(storage_path, 60)
        signed_url = res.get("signedURL") or res.get("signedUrl")
        if not signed_url:
            logger.warning(f"No signed URL for {storage_path}: {res}")
            return None

        resp = http_requests.get(signed_url, timeout=30)
        resp.raise_for_status()
        return resp.content
    except Exception as e:
        logger.error(f"Failed to fetch creative {creative['id']}: {e}")
        return None


def _analyze_image_with_vision(image_bytes: bytes, mime_type: str, creative: dict) -> str:
    """Send an image to Claude Vision and get a visual description."""
    client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY)
    b64 = base64.standard_b64encode(image_bytes).decode("utf-8")

    # Determine media type for the API
    media_type = mime_type
    if media_type not in ("image/jpeg", "image/png", "image/gif", "image/webp"):
        media_type = "image/jpeg"  # fallback

    message = client.messages.create(
        model=VISION_MODEL,
        max_tokens=1024,
        messages=[{
            "role": "user",
            "content": [
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": media_type,
                        "data": b64,
                    },
                },
                {
                    "type": "text",
                    "text": (
                        "Analyze this ad creative image in detail for A/B testing purposes. Describe:\n"
                        "1. What is shown (product, people, setting, colors, composition)\n"
                        "2. The visual style and mood (minimal, vibrant, lifestyle, etc.)\n"
                        "3. Any text overlays or logos visible\n"
                        "4. The likely target audience and emotional appeal\n"
                        "5. Key selling points communicated visually\n\n"
                        "Be concise but thorough. 3-5 sentences."
                    ),
                },
            ],
        }],
    )

    return message.content[0].text.strip()


def _extract_video_frames(video_bytes: bytes, num_frames: int = 4) -> list[bytes]:
    """Extract evenly-spaced keyframes from a video using ffmpeg."""
    frames: list[bytes] = []

    with tempfile.TemporaryDirectory(prefix="adlab_frames_") as tmp_dir:
        video_path = Path(tmp_dir) / "input.mp4"
        video_path.write_bytes(video_bytes)

        # Get video duration
        probe_cmd = [
            "ffprobe", "-v", "quiet", "-print_format", "json",
            "-show_format", str(video_path),
        ]
        try:
            probe_result = subprocess.run(probe_cmd, capture_output=True, text=True, timeout=10)
            probe_data = json.loads(probe_result.stdout)
            duration = float(probe_data.get("format", {}).get("duration", 10))
        except Exception:
            duration = 10.0

        # Extract frames at evenly spaced intervals
        interval = max(duration / (num_frames + 1), 0.5)
        for i in range(num_frames):
            timestamp = interval * (i + 1)
            frame_path = Path(tmp_dir) / f"frame_{i:03d}.jpg"

            cmd = [
                "ffmpeg", "-y", "-ss", str(round(timestamp, 2)),
                "-i", str(video_path),
                "-frames:v", "1", "-q:v", "2",
                str(frame_path),
            ]
            try:
                subprocess.run(cmd, capture_output=True, timeout=15)
                if frame_path.exists() and frame_path.stat().st_size > 0:
                    frames.append(frame_path.read_bytes())
            except Exception as e:
                logger.warning(f"Failed to extract frame {i}: {e}")

    return frames


def _analyze_video_frames_with_vision(frames: list[bytes], creative: dict) -> str:
    """Send video keyframes to Claude Vision for visual description."""
    if not frames:
        return ""

    client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY)

    content: list[dict] = []
    for i, frame_bytes in enumerate(frames):
        b64 = base64.standard_b64encode(frame_bytes).decode("utf-8")
        content.append({
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": "image/jpeg",
                "data": b64,
            },
        })

    content.append({
        "type": "text",
        "text": (
            f"These are {len(frames)} keyframes extracted from an ad video '{creative.get('fileName', 'video')}'.\n\n"
            "Analyze this video ad for A/B testing purposes. Describe:\n"
            "1. What happens in the video (narrative/story arc across frames)\n"
            "2. Products or services shown\n"
            "3. Visual style, colors, mood, setting\n"
            "4. Any text overlays, logos, or branding visible\n"
            "5. The likely target audience and emotional appeal\n"
            "6. Key selling points communicated visually\n\n"
            "Be concise but thorough. 4-6 sentences."
        ),
    })

    message = client.messages.create(
        model=VISION_MODEL,
        max_tokens=1024,
        messages=[{"role": "user", "content": content}],
    )

    return message.content[0].text.strip()


def _extract_audio_transcript(video_bytes: bytes) -> str:
    """Extract audio from video and transcribe using Whisper."""
    with tempfile.TemporaryDirectory(prefix="adlab_audio_") as tmp_dir:
        video_path = Path(tmp_dir) / "input.mp4"
        audio_path = Path(tmp_dir) / "audio.wav"
        video_path.write_bytes(video_bytes)

        # Extract audio with ffmpeg
        cmd = [
            "ffmpeg", "-y", "-i", str(video_path),
            "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1",
            str(audio_path),
        ]
        try:
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            if not audio_path.exists() or audio_path.stat().st_size < 1000:
                logger.info("No meaningful audio track found in video")
                return ""
        except Exception as e:
            logger.error(f"Failed to extract audio: {e}")
            return ""

        # Transcribe with Whisper
        try:
            import whisper
            model = whisper.load_model("base")  # 'base' is fast and decent quality
            result = model.transcribe(str(audio_path), language=None)
            transcript = result.get("text", "").strip()
            return transcript
        except ImportError:
            logger.warning("Whisper not installed — skipping transcription. Install with: pip install openai-whisper")
            return "[Whisper not installed — run: pip install openai-whisper]"
        except Exception as e:
            logger.error(f"Whisper transcription failed: {e}")
            return ""


def _sse_event(event: str, data: dict) -> str:
    """Format a Server-Sent Event."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("/creatives/{creative_id}/analyze")
async def analyze_creative(creative_id: str) -> dict:
    """Analyze a single creative — vision description + transcript (for videos)."""
    if not settings.ANTHROPIC_API_KEY:
        raise HTTPException(status_code=400, detail="ANTHROPIC_API_KEY not configured")

    db = get_db()
    resp = db.table("Creative").select("*").eq("id", creative_id).single().execute()
    if resp.data is None:
        raise HTTPException(status_code=404, detail="Creative not found")

    creative = resp.data
    file_bytes = _fetch_creative_bytes(creative)
    if file_bytes is None:
        raise HTTPException(status_code=400, detail="Could not fetch creative file from storage")

    asset_type = creative.get("assetType", "IMAGE")
    visual_description = ""
    transcript = ""

    if asset_type == "IMAGE":
        visual_description = _analyze_image_with_vision(
            file_bytes, creative.get("mimeType", "image/jpeg"), creative
        )
    elif asset_type == "VIDEO":
        # Extract frames and analyze visually
        frames = _extract_video_frames(file_bytes, num_frames=4)
        if frames:
            visual_description = _analyze_video_frames_with_vision(frames, creative)

        # Extract audio transcript
        transcript = _extract_audio_transcript(file_bytes)

    # Update the creative record
    update_data: dict = {}
    if visual_description:
        update_data["visualDescription"] = visual_description
    if transcript:
        update_data["transcript"] = transcript

    if update_data:
        db.table("Creative").update(update_data).eq("id", creative_id).execute()

    return {
        "creativeId": creative_id,
        "assetType": asset_type,
        "visualDescription": visual_description,
        "transcript": transcript,
    }


@router.post("/campaigns/{campaign_id}/analyze")
async def analyze_all_creatives(campaign_id: str):
    """Analyze all creatives in a campaign with SSE progress."""
    if not settings.ANTHROPIC_API_KEY:
        raise HTTPException(status_code=400, detail="ANTHROPIC_API_KEY not configured")

    db = get_db()

    # Verify campaign
    campaign_resp = db.table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if campaign_resp.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Get all creatives that haven't been analyzed yet (or all)
    creatives_resp = (
        db.table("Creative")
        .select("*")
        .eq("campaignId", campaign_id)
        .execute()
    )
    creatives = creatives_resp.data
    if not creatives:
        raise HTTPException(status_code=400, detail="No creatives found")

    def stream():
        total = len(creatives)
        analyzed = 0
        errors = 0

        yield _sse_event("start", {
            "total": total,
            "message": f"Analyzing {total} creative{'s' if total != 1 else ''}...",
        })

        for idx, creative in enumerate(creatives):
            name = creative.get("fileName", "unknown")
            asset_type = creative.get("assetType", "IMAGE")

            # Skip if already analyzed
            if creative.get("visualDescription"):
                yield _sse_event("progress", {
                    "index": idx + 1,
                    "total": total,
                    "creative_name": name,
                    "step": "skipped",
                    "message": f"Already analyzed: {name}",
                })
                analyzed += 1
                continue

            yield _sse_event("progress", {
                "index": idx + 1,
                "total": total,
                "creative_name": name,
                "step": "fetching",
                "message": f"Fetching {name}...",
            })

            file_bytes = _fetch_creative_bytes(creative)
            if file_bytes is None:
                errors += 1
                yield _sse_event("progress", {
                    "index": idx + 1,
                    "total": total,
                    "creative_name": name,
                    "step": "error",
                    "message": f"Could not fetch {name} from storage",
                    "error": True,
                })
                continue

            try:
                visual_description = ""
                transcript = ""

                if asset_type == "IMAGE":
                    yield _sse_event("progress", {
                        "index": idx + 1,
                        "total": total,
                        "creative_name": name,
                        "step": "vision",
                        "message": f"Analyzing image: {name}...",
                    })
                    visual_description = _analyze_image_with_vision(
                        file_bytes, creative.get("mimeType", "image/jpeg"), creative
                    )

                elif asset_type == "VIDEO":
                    yield _sse_event("progress", {
                        "index": idx + 1,
                        "total": total,
                        "creative_name": name,
                        "step": "frames",
                        "message": f"Extracting video frames: {name}...",
                    })
                    frames = _extract_video_frames(file_bytes, num_frames=4)

                    if frames:
                        yield _sse_event("progress", {
                            "index": idx + 1,
                            "total": total,
                            "creative_name": name,
                            "step": "vision",
                            "message": f"Analyzing {len(frames)} frames with Claude Vision: {name}...",
                        })
                        visual_description = _analyze_video_frames_with_vision(frames, creative)

                    yield _sse_event("progress", {
                        "index": idx + 1,
                        "total": total,
                        "creative_name": name,
                        "step": "transcript",
                        "message": f"Transcribing audio: {name}...",
                    })
                    transcript = _extract_audio_transcript(file_bytes)

                # Save to DB
                update_data: dict = {}
                if visual_description:
                    update_data["visualDescription"] = visual_description
                if transcript:
                    update_data["transcript"] = transcript

                if update_data:
                    db.table("Creative").update(update_data).eq("id", creative["id"]).execute()

                analyzed += 1
                yield _sse_event("progress", {
                    "index": idx + 1,
                    "total": total,
                    "creative_name": name,
                    "step": "done",
                    "message": f"Done: {name}" + (f" (transcript: {len(transcript)} chars)" if transcript else ""),
                    "visualDescription": visual_description[:100] + "..." if len(visual_description) > 100 else visual_description,
                    "hasTranscript": bool(transcript),
                })

            except Exception as e:
                errors += 1
                logger.error(f"Error analyzing {name}: {e}")
                yield _sse_event("progress", {
                    "index": idx + 1,
                    "total": total,
                    "creative_name": name,
                    "step": "error",
                    "message": f"Error analyzing {name}: {str(e)[:100]}",
                    "error": True,
                })

        yield _sse_event("done", {
            "analyzed": analyzed,
            "errors": errors,
            "total": total,
            "message": f"Analyzed {analyzed}/{total} creatives" + (f" ({errors} errors)" if errors else ""),
        })

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
