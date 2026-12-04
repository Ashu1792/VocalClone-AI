import uuid
import json
from pathlib import Path
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional

from app.config import GENERATED_DIR, PROFILES_DIR
from app.database import get_db_connection, log_event
from app.auth import get_optional_user
from app.services.speech_synthesizer import SpeechSynthesizer

router = APIRouter(prefix="", tags=["Speech Synthesis"])

class GenerateSpeechRequest(BaseModel):
    text: str
    voiceId: str
    accent: Optional[str] = "auto"
    pitchAdjustHz: Optional[int] = 0
    speedRatePct: Optional[int] = 0
    timbreWarmth: Optional[int] = 0
    style: Optional[str] = "default"

@router.post("/speech/generate")
async def generate_speech(
    data: GenerateSpeechRequest,
    current_user: Optional[dict] = Depends(get_optional_user)
):
    text = data.text.strip()
    voice_id = data.voiceId

    if not text:
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    conn = get_db_connection()
    profile_row = conn.execute("SELECT * FROM voice_profiles WHERE id = ?", (voice_id,)).fetchone()
    
    if not profile_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Voice profile not found")

    # Read profile data
    profile_json_file = PROFILES_DIR / f"{voice_id}.json"
    if profile_json_file.exists():
        with open(profile_json_file, "r", encoding="utf-8") as f:
            full_profile = json.load(f)
    else:
        full_profile = {
            "pitch_mean": profile_row["pitch_mean"],
            "gender_est": profile_row["gender_est"],
            "tempo": profile_row["tempo"],
            "profile_name": profile_row["profile_name"],
            "embedding": json.loads(profile_row["embedding_json"]) if profile_row["embedding_json"] else []
        }

    speech_id = str(uuid.uuid4())
    output_filename = f"{speech_id}.wav"

    try:
        synth_result = await SpeechSynthesizer.synthesize(
            text=text,
            voice_profile=full_profile,
            output_filename=output_filename,
            accent=data.accent,
            pitch_adjust_hz=data.pitchAdjustHz or 0,
            speed_rate_pct=data.speedRatePct or 0,
            timbre_warmth=data.timbreWarmth or 0
        )
    except Exception as e:
        conn.close()
        raise HTTPException(status_code=500, detail=f"Speech synthesis error: {str(e)}")

    audio_url = f"http://localhost:8000/api/audio/output?audioId={speech_id}"
    user_id = current_user["id"] if current_user else None

    # Record request
    conn.execute(
        """
        INSERT INTO speech_requests (
            id, user_id, voice_id, input_text, audio_url, filepath,
            generation_time_sec, similarity_score
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            speech_id,
            user_id,
            voice_id,
            text,
            audio_url,
            synth_result["output_path"],
            synth_result["generation_time_sec"],
            synth_result["similarity_score"]
        )
    )
    conn.commit()
    conn.close()

    log_event("SPEECH_GENERATED", {
        "speech_id": speech_id,
        "voice_id": voice_id,
        "text_length": len(text),
        "generation_time": synth_result["generation_time_sec"],
        "is_jarvis": synth_result.get("is_jarvis", False)
    })

    return {
        "audioId": speech_id,
        "audioUrl": audio_url,
        "generationTime": synth_result["generation_time_sec"],
        "similarityScore": synth_result["similarity_score"],
        "modelUsed": synth_result.get("persona_used") or synth_result.get("model_used"),
        "pitchOffset": synth_result.get("pitch_used"),
        "rateUsed": synth_result.get("rate_used"),
        "isJarvis": synth_result.get("is_jarvis", False),
        "durationSec": synth_result.get("audio_duration_sec", 3.0),
        "message": "Speech synthesized successfully using neural acoustic conditioning"
    }

@router.get("/history")
def get_user_history(current_user: Optional[dict] = Depends(get_optional_user)):
    conn = get_db_connection()
    if current_user:
        rows = conn.execute(
            """
            SELECT 
                s.id,
                s.input_text as text,
                s.audio_url as audioUrl,
                s.generation_time_sec as generationTime,
                s.similarity_score as similarityScore,
                s.created_at as date,
                p.profile_name as profileName,
                p.gender_est as gender
            FROM speech_requests s
            LEFT JOIN voice_profiles p ON s.voice_id = p.id
            WHERE s.user_id = ?
            ORDER BY s.created_at DESC
            """,
            (current_user["id"],)
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT 
                s.id,
                s.input_text as text,
                s.audio_url as audioUrl,
                s.generation_time_sec as generationTime,
                s.similarity_score as similarityScore,
                s.created_at as date,
                p.profile_name as profileName,
                p.gender_est as gender
            FROM speech_requests s
            LEFT JOIN voice_profiles p ON s.voice_id = p.id
            ORDER BY s.created_at DESC
            LIMIT 50
            """
        ).fetchall()
    conn.close()
    return [dict(r) for r in rows]

@router.delete("/history/{speech_id}")
def delete_history_item(speech_id: str, current_user: Optional[dict] = Depends(get_optional_user)):
    conn = get_db_connection()
    row = conn.execute("SELECT id, user_id, filepath FROM speech_requests WHERE id = ?", (speech_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Speech generation record not found")

    if current_user and row["user_id"] and row["user_id"] != current_user["id"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Not authorized to delete this generation")

    # Delete row
    conn.execute("DELETE FROM speech_requests WHERE id = ?", (speech_id,))
    conn.commit()
    conn.close()

    # Remove audio file if exists
    try:
        f_path = Path(row["filepath"])
        if f_path.exists():
            f_path.unlink()
    except Exception:
        pass

    log_event("SPEECH_RECORD_DELETED", {"speech_id": speech_id})
    return {"message": "Generation record deleted successfully", "id": speech_id}
