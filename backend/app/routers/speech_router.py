import asyncio
import json
from pathlib import Path
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.auth import get_current_user, to_utc_iso
from app.config import PROFILES_DIR, TRAINED_MODELS_DIR
from app.database import get_db, log_event
from app.services.speech_synthesizer import SpeechSynthesizer

router = APIRouter(prefix="", tags=["Speech Synthesis"])


class GenerateSpeechRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2500)
    voiceId: str
    stability: Optional[float] = Field(default=0.65, ge=0.0, le=1.0)
    similarityBoost: Optional[float] = Field(default=0.75, ge=0.0, le=1.0)
    speed: Optional[float] = Field(default=1.0, ge=0.7, le=1.4)
    pitchShift: Optional[float] = Field(default=0.0, ge=-6.0, le=6.0)
    clarityEnhance: Optional[bool] = True


@router.post("/speech/generate")
async def generate_speech(
    data: GenerateSpeechRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    text = data.text.strip()
    voice_id = data.voiceId

    if not text:
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    with get_db() as conn:
        profile_row = conn.execute(
            "SELECT * FROM voice_profiles WHERE id = ?", (voice_id,)
        ).fetchone()

    if not profile_row:
        raise HTTPException(status_code=404, detail="Voice model not found")

    if profile_row["user_id"] != current_user["id"] and current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Not authorized to synthesize with this voice model")

    profile_json_file = PROFILES_DIR / f"{voice_id}.json"
    if profile_json_file.exists():
        full_profile = json.loads(profile_json_file.read_text(encoding="utf-8"))
    else:
        full_profile = {
            "pitch_mean": profile_row["pitch_mean"],
            "gender_est": profile_row["gender_est"],
            "tempo": profile_row["tempo"],
            "profile_name": profile_row["profile_name"],
            "model_dir": profile_row["model_dir"] or str(TRAINED_MODELS_DIR / voice_id),
            "reference_audio_path": profile_row["reference_audio_path"],
            "embedding": json.loads(profile_row["embedding_json"]) if profile_row["embedding_json"] else [],
        }

    speech_id = str(uuid.uuid4())
    output_filename = f"{speech_id}.wav"

    try:
        synth_result = await asyncio.to_thread(
            SpeechSynthesizer.synthesize,
            text=text,
            voice_id=voice_id,
            voice_profile=full_profile,
            output_filename=output_filename,
            stability=data.stability if data.stability is not None else 0.65,
            similarity_boost=data.similarityBoost if data.similarityBoost is not None else 0.75,
            speed=data.speed if data.speed is not None else 1.0,
            pitch_shift=data.pitchShift if data.pitchShift is not None else 0.0,
            clarity_enhance=True if data.clarityEnhance is None else data.clarityEnhance,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Speech synthesis error: {str(exc)}")

    base_url = str(request.base_url).rstrip("/")
    audio_url = f"{base_url}/api/audio/output?audioId={speech_id}"
    ref_url = f"{base_url}/api/audio/voice-sample/{voice_id}"
    user_id = current_user["id"]

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO speech_requests (
                id, user_id, voice_id, input_text, audio_url, filepath,
                generation_time_sec, similarity_score, duration_sec, model_used,
                stability, similarity_boost, speed, pitch_shift, clarity_enhance
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                speech_id,
                user_id,
                voice_id,
                text,
                audio_url,
                synth_result["output_path"],
                synth_result["generation_time_sec"],
                synth_result["similarity_score"],
                synth_result["audio_duration_sec"],
                synth_result["model_used"],
                data.stability if data.stability is not None else 0.65,
                data.similarityBoost if data.similarityBoost is not None else 0.75,
                data.speed if data.speed is not None else 1.0,
                data.pitchShift if data.pitchShift is not None else 0.0,
                1 if (True if data.clarityEnhance is None else data.clarityEnhance) else 0,
            ),
        )

    log_event(
        "SPEECH_GENERATED",
        {
            "speech_id": speech_id,
            "voice_id": voice_id,
            "text_length": len(text),
            "generation_time": synth_result["generation_time_sec"],
            "similarity_score": synth_result["similarity_score"],
        },
        user_id=user_id,
    )

    return {
        "audioId": speech_id,
        "audioUrl": audio_url,
        "referenceAudioUrl": ref_url,
        "voiceId": voice_id,
        "profileName": profile_row["profile_name"],
        "generationTime": synth_result["generation_time_sec"],
        "similarityScore": synth_result["similarity_score"],
        "modelUsed": synth_result["model_used"],
        "sampleRate": synth_result["sample_rate"],
        "durationSec": synth_result["audio_duration_sec"],
        "message": "Cloned speech synthesized successfully",
    }


@router.get("/history")
def get_user_history(
    request: Request,
    limit: int = Query(default=100, ge=1, le=200),
    q: str = Query(default="", max_length=120),
    current_user: dict = Depends(get_current_user),
):
    base_url = str(request.base_url).rstrip("/")
    where_sql = "WHERE s.user_id = ?"
    params = [current_user["id"]]
    if q.strip():
        like = f"%{q.strip().lower()}%"
        where_sql += " AND (LOWER(s.input_text) LIKE ? OR LOWER(COALESCE(p.profile_name, '')) LIKE ?)"
        params.extend([like, like])

    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT
                s.id,
                s.voice_id AS voiceId,
                s.input_text AS text,
                s.audio_url AS audioUrl,
                s.generation_time_sec AS generationTime,
                s.similarity_score AS similarityScore,
                s.duration_sec AS durationSec,
                s.model_used AS modelUsed,
                s.stability AS stability,
                s.similarity_boost AS similarityBoost,
                s.speed AS speed,
                s.pitch_shift AS pitchShift,
                s.clarity_enhance AS clarityEnhance,
                s.created_at AS date,
                p.profile_name AS profileName,
                p.gender_est AS gender,
                p.pitch_mean AS pitchMean,
                p.snr_db AS snrDb,
                p.consistency_score AS consistencyScore
            FROM speech_requests s
            LEFT JOIN voice_profiles p ON s.voice_id = p.id
            {where_sql}
            ORDER BY s.created_at DESC
            LIMIT ?
            """,
            (*params, limit),
        ).fetchall()

    results = []
    for r in rows:
        item = dict(r)
        item["date"] = to_utc_iso(item.get("date"))
        item["audioUrl"] = f"{base_url}/api/audio/output?audioId={item['id']}"
        item["referenceAudioUrl"] = (
            f"{base_url}/api/audio/voice-sample/{item['voiceId']}"
            if item.get("voiceId")
            else None
        )
        results.append(item)
    return results


@router.delete("/history/{speech_id}")
def delete_history_item(speech_id: str, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, user_id, filepath FROM speech_requests WHERE id = ?", (speech_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Speech generation record not found")

        if row["user_id"] != current_user["id"] and current_user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Not authorized to delete this generation")

        conn.execute("DELETE FROM speech_requests WHERE id = ?", (speech_id,))

    try:
        f_path = Path(row["filepath"])
        if f_path.exists():
            f_path.unlink()
    except OSError:
        pass

    log_event("SPEECH_RECORD_DELETED", {"speech_id": speech_id}, user_id=current_user["id"])
    return {"message": "Generation record deleted successfully", "id": speech_id}
