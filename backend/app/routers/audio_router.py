from pathlib import Path
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.auth import get_current_user
from app.config import (
    ALLOWED_EXTENSIONS,
    GENERATED_DIR,
    MAX_AUDIO_SIZE_BYTES,
    PROCESSED_DIR,
    TRAINED_MODELS_DIR,
    UPLOAD_DIR,
)
from app.database import get_db, log_event
from app.services.audio_processor import AudioProcessor

router = APIRouter(prefix="/audio", tags=["Audio Processing"])

MEDIA_TYPES = {
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".webm": "audio/webm",
    ".flac": "audio/flac",
}


class ProcessAudioRequest(BaseModel):
    audioId: str


def _media_type_for(path: Path) -> str:
    return MEDIA_TYPES.get(path.suffix.lower(), "application/octet-stream")


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_audio(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file provided")

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format '{ext}'. Supported formats: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    audio_id = str(uuid.uuid4())
    stored_filename = f"{audio_id}{ext}"
    dest_path = UPLOAD_DIR / stored_filename

    total_bytes = 0
    try:
        with open(dest_path, "wb") as buffer:
            while chunk := await file.read(1024 * 1024):
                total_bytes += len(chunk)
                if total_bytes > MAX_AUDIO_SIZE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum size of {MAX_AUDIO_SIZE_BYTES // (1024 * 1024)} MB",
                    )
                buffer.write(chunk)
    except HTTPException:
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
        raise

    if total_bytes == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty")

    user_id = current_user["id"]

    with get_db() as conn:
        conn.execute(
            "INSERT INTO voice_samples (id, user_id, filename, filepath, original_name, status) VALUES (?, ?, ?, ?, ?, ?)",
            (audio_id, user_id, stored_filename, str(dest_path), Path(file.filename).name, "uploaded"),
        )

    log_event("AUDIO_UPLOAD", {"audio_id": audio_id, "filename": Path(file.filename).name}, user_id=user_id)
    return {
        "audioId": audio_id,
        "filename": Path(file.filename).name,
        "message": "Voice sample uploaded successfully",
    }


@router.post("/process")
def process_audio(
    data: ProcessAudioRequest,
    current_user: dict = Depends(get_current_user),
):
    audio_id = data.audioId
    with get_db() as conn:
        sample = conn.execute("SELECT * FROM voice_samples WHERE id = ?", (audio_id,)).fetchone()

    if not sample:
        raise HTTPException(status_code=404, detail="Audio sample not found")

    if sample["user_id"] and sample["user_id"] != current_user["id"] and current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Not authorized to process this audio sample")

    raw_path = Path(sample["filepath"])
    if not raw_path.exists():
        raise HTTPException(status_code=404, detail="Audio file missing on disk")

    processed_id = str(uuid.uuid4())
    processed_filename = f"{processed_id}.wav"

    try:
        metrics = AudioProcessor.process_voice_sample(raw_path, processed_filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Audio processing error: {str(exc)}")

    with get_db() as conn:
        conn.execute(
            "UPDATE voice_samples SET duration = ?, sample_rate = ?, status = 'processed' WHERE id = ?",
            (metrics["duration"], metrics["sample_rate"], audio_id),
        )
        conn.execute(
            """
            INSERT INTO processed_audio (
                id, sample_id, user_id, filepath, snr_db, raw_duration, duration,
                active_speech_sec, sample_rate, rms_energy, quality_verdict, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                processed_id,
                audio_id,
                sample["user_id"] or current_user["id"],
                metrics["processed_path"],
                metrics["snr_db"],
                metrics["raw_duration"],
                metrics["duration"],
                metrics["active_speech_sec"],
                metrics["sample_rate"],
                metrics["rms_energy"],
                metrics["quality_verdict"],
                "processed",
            ),
        )

    log_event(
        "AUDIO_PROCESS",
        {"audio_id": audio_id, "processed_id": processed_id, "metrics": metrics},
        user_id=current_user["id"],
    )
    return {
        "processedAudioId": processed_id,
        "audioId": audio_id,
        "rawDuration": metrics["raw_duration"],
        "duration": metrics["duration"],
        "activeSpeechSec": metrics["active_speech_sec"],
        "sampleRate": metrics["sample_rate"],
        "snr": metrics["snr_db"],
        "rmsEnergy": metrics["rms_energy"],
        "qualityVerdict": metrics["quality_verdict"],
        "message": "Audio denoised, VAD-segmented, and normalized",
    }


def _safe_child_path(base_dir: Path, filename: str) -> Optional[Path]:
    """Resolve a filename safely within base_dir, preventing path traversal."""
    clean_name = Path(filename).name
    if not clean_name or clean_name != filename:
        return None
    candidate = (base_dir / clean_name).resolve()
    if candidate.parent == base_dir.resolve() and candidate.exists() and candidate.is_file():
        return candidate
    return None


@router.get("/voice-sample/{voice_id}")
def get_trained_voice_reference(voice_id: str):
    """Serve the cleaned reference WAV audio used to train a cloned voice profile."""
    clean_id = Path(voice_id).name
    if not clean_id or clean_id != voice_id:
        raise HTTPException(status_code=400, detail="Invalid voice ID")

    ref_path = TRAINED_MODELS_DIR / clean_id / "reference.wav"
    if ref_path.exists():
        return FileResponse(str(ref_path), media_type="audio/wav")

    with get_db() as conn:
        row = conn.execute(
            "SELECT reference_audio_path FROM voice_profiles WHERE id = ?", (clean_id,)
        ).fetchone()
        if row and row["reference_audio_path"]:
            p = Path(row["reference_audio_path"])
            if p.exists():
                return FileResponse(str(p), media_type=_media_type_for(p))

    raise HTTPException(status_code=404, detail="Voice reference audio not found")


def _file_response_with_disposition(path: Path, download: bool, fallback_name: str) -> FileResponse:
    media_type = _media_type_for(path)
    if download:
        return FileResponse(str(path), media_type=media_type, filename=fallback_name)
    return FileResponse(str(path), media_type=media_type)


@router.get("/output")
def get_audio_output(
    audioId: str = Query(..., min_length=3, description="Exact ID or filename of audio"),
    download: bool = Query(default=False, description="Force attachment download header"),
):
    clean_id = audioId.strip()
    with get_db() as conn:
        req = conn.execute(
            "SELECT filepath FROM speech_requests WHERE id = ?",
            (clean_id,),
        ).fetchone()
        if req and Path(req["filepath"]).exists():
            p = Path(req["filepath"])
            return _file_response_with_disposition(p, download, f"vocalclone_{clean_id[:8]}{p.suffix or '.wav'}")

        proc = conn.execute("SELECT filepath FROM processed_audio WHERE id = ?", (clean_id,)).fetchone()
        if proc and Path(proc["filepath"]).exists():
            p = Path(proc["filepath"])
            return _file_response_with_disposition(p, download, f"processed_{clean_id[:8]}{p.suffix or '.wav'}")

        samp = conn.execute("SELECT filepath, original_name FROM voice_samples WHERE id = ?", (clean_id,)).fetchone()
        if samp and Path(samp["filepath"]).exists():
            p = Path(samp["filepath"])
            return _file_response_with_disposition(p, download, samp["original_name"] or p.name)

    for directory in (GENERATED_DIR, PROCESSED_DIR):
        safe_path = _safe_child_path(directory, clean_id)
        if safe_path:
            return _file_response_with_disposition(safe_path, download, safe_path.name)

    raise HTTPException(status_code=404, detail="Audio file not found")
