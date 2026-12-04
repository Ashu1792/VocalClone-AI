import uuid
import shutil
from pathlib import Path
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Optional

from app.config import UPLOAD_DIR, PROCESSED_DIR, GENERATED_DIR, SAMPLE_VOICES_DIR, ALLOWED_EXTENSIONS
from app.database import get_db_connection, log_event
from app.auth import get_optional_user
from app.services.audio_processor import AudioProcessor

router = APIRouter(prefix="/audio", tags=["Audio Processing"])

class ProcessAudioRequest(BaseModel):
    audioId: str

@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_audio(
    file: UploadFile = File(...),
    current_user: Optional[dict] = Depends(get_optional_user)
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file provided")

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format '{ext}'. Supported formats: {', '.join(ALLOWED_EXTENSIONS)}"
        )

    audio_id = str(uuid.uuid4())
    stored_filename = f"{audio_id}{ext}"
    dest_path = UPLOAD_DIR / stored_filename

    # Save to disk
    with open(dest_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    user_id = current_user["id"] if current_user else None

    # Save record
    conn = get_db_connection()
    conn.execute(
        "INSERT INTO voice_samples (id, user_id, filename, filepath, original_name, status) VALUES (?, ?, ?, ?, ?, ?)",
        (audio_id, user_id, stored_filename, str(dest_path), file.filename, "uploaded")
    )
    conn.commit()
    conn.close()

    log_event("AUDIO_UPLOAD", {"audio_id": audio_id, "filename": file.filename})
    return {
        "audioId": audio_id,
        "filename": file.filename,
        "message": "Voice sample uploaded successfully"
    }

@router.post("/process")
def process_audio(
    data: ProcessAudioRequest,
    current_user: Optional[dict] = Depends(get_optional_user)
):
    audio_id = data.audioId
    conn = get_db_connection()
    sample = conn.execute("SELECT * FROM voice_samples WHERE id = ?", (audio_id,)).fetchone()
    
    if not sample:
        conn.close()
        raise HTTPException(status_code=404, detail="Audio sample not found")

    raw_path = Path(sample["filepath"])
    if not raw_path.exists():
        conn.close()
        raise HTTPException(status_code=404, detail="Audio file missing on disk")

    processed_id = str(uuid.uuid4())
    processed_filename = f"{processed_id}.wav"

    try:
        metrics = AudioProcessor.process_voice_sample(raw_path, processed_filename)
    except Exception as e:
        conn.close()
        raise HTTPException(status_code=500, detail=f"Audio processing error: {str(e)}")

    # Update database
    conn.execute(
        "UPDATE voice_samples SET duration = ?, sample_rate = ?, status = 'processed' WHERE id = ?",
        (metrics["duration"], metrics["sample_rate"], audio_id)
    )
    conn.execute(
        "INSERT INTO processed_audio (id, sample_id, filepath, snr_db, duration, sample_rate, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (processed_id, audio_id, metrics["processed_path"], metrics["snr_db"], metrics["duration"], metrics["sample_rate"], "processed")
    )
    conn.commit()
    conn.close()

    log_event("AUDIO_PROCESS", {"audio_id": audio_id, "processed_id": processed_id, "metrics": metrics})
    return {
        "processedAudioId": processed_id,
        "audioId": audio_id,
        "duration": metrics["duration"],
        "sampleRate": metrics["sample_rate"],
        "snr": metrics["snr_db"],
        "rmsEnergy": metrics["rms_energy"],
        "message": "Audio cleaned, normalized, and processed successfully"
    }

@router.get("/output")
def get_audio_output(audioId: str = Query(..., description="ID or filename of audio")):
    # Check generated files
    conn = get_db_connection()
    req = conn.execute("SELECT filepath FROM speech_requests WHERE id = ? OR audio_url LIKE ?", (audioId, f"%{audioId}%")).fetchone()
    if req and Path(req["filepath"]).exists():
        conn.close()
        return FileResponse(req["filepath"], media_type="audio/wav")

    # Check processed files
    proc = conn.execute("SELECT filepath FROM processed_audio WHERE id = ?", (audioId,)).fetchone()
    if proc and Path(proc["filepath"]).exists():
        conn.close()
        return FileResponse(proc["filepath"], media_type="audio/wav")

    # Check raw samples
    samp = conn.execute("SELECT filepath FROM voice_samples WHERE id = ?", (audioId,)).fetchone()
    if samp and Path(samp["filepath"]).exists():
        conn.close()
        return FileResponse(samp["filepath"], media_type="audio/wav")

    conn.close()

    # Check direct filename in generated directory
    direct_path = GENERATED_DIR / audioId
    if direct_path.exists():
        return FileResponse(str(direct_path), media_type="audio/wav")

    direct_proc = PROCESSED_DIR / audioId
    if direct_proc.exists():
        return FileResponse(str(direct_proc), media_type="audio/wav")

    # Check sample voices directory
    direct_sample = SAMPLE_VOICES_DIR / audioId
    if direct_sample.exists():
        return FileResponse(str(direct_sample), media_type="audio/wav")

    raise HTTPException(status_code=404, detail="Audio file not found")

@router.get("/sample/{sample_name}")
def get_sample_voice(sample_name: str):
    target = SAMPLE_VOICES_DIR / sample_name
    if not target.exists():
        target = SAMPLE_VOICES_DIR / f"{sample_name}.wav"
    if not target.exists():
        target = SAMPLE_VOICES_DIR / f"sample_{sample_name}.wav"
    if target.exists():
        return FileResponse(str(target), media_type="audio/wav")
    raise HTTPException(status_code=404, detail="Sample voice not found")
