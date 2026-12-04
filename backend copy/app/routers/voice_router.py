import uuid
import json
from pathlib import Path
from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel, Field
from typing import Optional, List

from app.config import PROFILES_DIR
from app.database import get_db_connection, log_event
from app.auth import get_optional_user, get_current_user
from app.services.speaker_encoder import SpeakerEncoder

router = APIRouter(prefix="/voice", tags=["Voice Cloning"])

class CloneVoiceRequest(BaseModel):
    processedAudioId: str
    profileName: Optional[str] = "Personal Voice Profile"

class UpdateVoiceProfileRequest(BaseModel):
    profileName: str = Field(..., min_length=1, max_length=100)

PRESET_VOICES = [
    # Male Voices
    {
        "id": "preset-ashu-pal",
        "name": "Ashu Pal (Indian Male)",
        "gender": "male",
        "pitchMean": 138.0,
        "vocalType": "Baritone",
        "accent": "indian",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_male_ashu.wav",
        "description": "Natural Indian English & Hindi baritone, ideal for technical presentations and explanations.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },
    {
        "id": "preset-aarav-sharma",
        "name": "Aarav Sharma (Hindi Conversational)",
        "gender": "male",
        "pitchMean": 125.0,
        "vocalType": "Warm Baritone",
        "accent": "hindi",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_male_aarav.wav",
        "description": "Warm, engaging conversational tone suited for audiobooks, narratives, and natural Hindi speech.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },
    {
        "id": "preset-jarvis-ai",
        "name": "J.A.R.V.I.S. (Iron Man AI Assistant)",
        "gender": "male",
        "pitchMean": 120.0,
        "vocalType": "Holographic AI Baritone",
        "accent": "jarvis",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_male_jarvis.wav",
        "description": "Crisp British Paul Bettany timbre with holographic acoustic sheen and authoritative delivery.",
        "embeddingDimensions": 128,
        "isJarvis": True,
    },
    {
        "id": "preset-vikram-singh",
        "name": "Vikram Singh (Deep Male Bass)",
        "gender": "male",
        "pitchMean": 108.0,
        "vocalType": "Deep Bass",
        "accent": "us",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_male_vikram.wav",
        "description": "Commanding low-frequency resonance for documentary narration, executive announcements, and trailers.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },
    {
        "id": "preset-marcus-us",
        "name": "Marcus Vance (US Bass)",
        "gender": "male",
        "pitchMean": 112.0,
        "vocalType": "Deep Bass",
        "accent": "us",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_male.wav",
        "description": "Commanding US deep bass narration for executive presentations and media.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },

    # Female Voices
    {
        "id": "preset-neha-verma",
        "name": "Neha Verma (Indian Female)",
        "gender": "female",
        "pitchMean": 225.0,
        "vocalType": "Clear Soprano",
        "accent": "indian",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_female_neha.wav",
        "description": "Articulate, expressive Indian English & Hindi tone with soft presence and natural intonation.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },
    {
        "id": "preset-pooja-patel",
        "name": "Pooja Patel (Hindi Soft Alto)",
        "gender": "female",
        "pitchMean": 210.0,
        "vocalType": "Soft Warm Alto",
        "accent": "hindi",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_female_pooja.wav",
        "description": "Gentle, compassionate voice texture ideal for friendly customer interactions, tutorials, and guided meditation.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },
    {
        "id": "preset-aditi-rao",
        "name": "Dr. Aditi Rao (Academic & News)",
        "gender": "female",
        "pitchMean": 240.0,
        "vocalType": "Crisp Soprano",
        "accent": "indian",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_female_aditi.wav",
        "description": "Clear, professional broadcast and academic tone with crisp consonants and confident pacing.",
        "embeddingDimensions": 128,
        "isJarvis": False,
    },
    {
        "id": "preset-friday-ai",
        "name": "F.R.I.D.A.Y. (Iron Man AI Assistant)",
        "gender": "female",
        "pitchMean": 195.0,
        "vocalType": "Holographic AI Mezzo",
        "accent": "uk",
        "sampleAudio": "http://localhost:8000/api/audio/sample/sample_female_friday.wav",
        "description": "Intelligent, calm Irish/British AI assistant delivery with high-clarity presence and holographic filtering.",
        "embeddingDimensions": 128,
        "isJarvis": True,
    }
]

def ensure_preset_profiles_in_db():
    """Ensure preset voices exist in voice_profiles table so they have valid DB IDs for synthesis."""
    try:
        conn = get_db_connection()
        for p in PRESET_VOICES:
            existing = conn.execute("SELECT id FROM voice_profiles WHERE id = ?", (p["id"],)).fetchone()
            if not existing:
                # Create dummy 128-d embedding
                dummy_emb = [round(float(0.01 * (i % 10)), 4) for i in range(128)]
                conn.execute(
                    """
                    INSERT INTO voice_profiles (
                        id, user_id, sample_id, profile_name, embedding_json,
                        pitch_mean, pitch_std, gender_est, tempo
                    ) VALUES (?, NULL, 'sample_preset', ?, ?, ?, 18.0, ?, 110.0)
                    """,
                    (p["id"], p["name"], json.dumps(dummy_emb), p["pitchMean"], p["gender"])
                )
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Preset profile seeding notice: {e}")

# Seed presets into DB
ensure_preset_profiles_in_db()

@router.get("/presets")
def get_preset_voices():
    """Returns curated preset voices for instant 1-click preview and synthesis."""
    return PRESET_VOICES

@router.post("/clone")
def clone_voice(
    data: CloneVoiceRequest,
    current_user: Optional[dict] = Depends(get_optional_user)
):
    processed_id = data.processedAudioId
    conn = get_db_connection()
    proc = conn.execute("SELECT * FROM processed_audio WHERE id = ?", (processed_id,)).fetchone()
    if not proc:
        conn.close()
        raise HTTPException(status_code=404, detail="Processed audio not found")

    proc_path = Path(proc["filepath"])
    if not proc_path.exists():
        conn.close()
        raise HTTPException(status_code=404, detail="Processed audio file not found on disk")

    try:
        profile_data = SpeakerEncoder.compute_voice_profile(proc_path, profile_hint=data.profileName or "")
    except Exception as e:
        conn.close()
        raise HTTPException(status_code=500, detail=f"Voice embedding extraction failed: {str(e)}")

    voice_id = str(uuid.uuid4())
    user_id = current_user["id"] if current_user else None

    # Persist embedding json file
    profile_json_path = PROFILES_DIR / f"{voice_id}.json"
    with open(profile_json_path, "w", encoding="utf-8") as f:
        json.dump(profile_data, f, indent=2)

    # Insert into database
    conn.execute(
        """
        INSERT INTO voice_profiles (
            id, user_id, sample_id, profile_name, embedding_json,
            pitch_mean, pitch_std, gender_est, tempo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            voice_id,
            user_id,
            proc["sample_id"],
            data.profileName,
            json.dumps(profile_data["embedding"]),
            profile_data["pitch"]["f0_mean"],
            profile_data["pitch"]["f0_std"],
            profile_data["pitch"]["gender_est"],
            profile_data["tempo"]
        )
    )
    conn.commit()
    conn.close()

    log_event("VOICE_CLONED", {
        "voice_id": voice_id,
        "gender": profile_data["pitch"]["gender_est"],
        "pitch_mean": profile_data["pitch"]["f0_mean"],
        "is_jarvis": profile_data.get("is_jarvis", False)
    })

    return {
        "voiceId": voice_id,
        "processedAudioId": processed_id,
        "profileName": data.profileName,
        "gender": profile_data["pitch"]["gender_est"],
        "pitchStats": profile_data["pitch"],
        "spectralStats": profile_data["spectral"],
        "tempo": profile_data["tempo"],
        "vocalType": profile_data.get("vocal_type", "Baritone"),
        "isJarvis": profile_data.get("is_jarvis", False),
        "embedding": profile_data["embedding"],
        "embeddingDimensions": profile_data["embedding_dims"],
        "message": "Few-shot voice cloning and speaker embeddings generated successfully"
    }

@router.get("/profiles")
def get_voice_profiles(current_user: Optional[dict] = Depends(get_optional_user)):
    conn = get_db_connection()
    if current_user:
        rows = conn.execute(
            """
            SELECT 
                p.id, p.profile_name, p.pitch_mean, p.pitch_std, p.gender_est, p.tempo, p.created_at,
                s.original_name as sampleName, s.id as sampleId
            FROM voice_profiles p
            LEFT JOIN voice_samples s ON p.sample_id = s.id
            WHERE p.user_id = ? OR p.user_id IS NULL
            ORDER BY p.created_at DESC
            """,
            (current_user["id"],)
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT 
                p.id, p.profile_name, p.pitch_mean, p.pitch_std, p.gender_est, p.tempo, p.created_at,
                s.original_name as sampleName, s.id as sampleId
            FROM voice_profiles p
            LEFT JOIN voice_samples s ON p.sample_id = s.id
            ORDER BY p.created_at DESC LIMIT 30
            """
        ).fetchall()
    conn.close()
    return [dict(r) for r in rows]

@router.get("/profiles/{voice_id}")
def get_voice_profile_detail(voice_id: str):
    conn = get_db_connection()
    row = conn.execute(
        "SELECT id, profile_name, pitch_mean, pitch_std, gender_est, tempo, embedding_json, created_at FROM voice_profiles WHERE id = ?",
        (voice_id,)
    ).fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Voice profile not found")

    res = dict(row)
    if res.get("embedding_json"):
        try:
            res["embedding"] = json.loads(res["embedding_json"])
        except Exception:
            res["embedding"] = []
    return res

@router.delete("/profiles/{voice_id}")
def delete_voice_profile(voice_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_db_connection()
    profile = conn.execute("SELECT id, user_id FROM voice_profiles WHERE id = ?", (voice_id,)).fetchone()
    if not profile:
        conn.close()
        raise HTTPException(status_code=404, detail="Voice profile not found")

    # If profile has user_id, ensure owner deletes it
    if profile["user_id"] and profile["user_id"] != current_user["id"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Not authorized to delete this profile")

    # Prevent deleting presets
    if voice_id.startswith("preset-"):
        conn.close()
        raise HTTPException(status_code=400, detail="Cannot delete system preset profiles")

    conn.execute("DELETE FROM voice_profiles WHERE id = ?", (voice_id,))
    conn.commit()
    conn.close()

    json_file = PROFILES_DIR / f"{voice_id}.json"
    if json_file.exists():
        try: json_file.unlink()
        except Exception: pass

    log_event("VOICE_PROFILE_DELETED", {"voice_id": voice_id, "user_id": current_user["id"]})
    return {"message": "Voice profile deleted successfully"}

@router.patch("/profiles/{voice_id}")
def rename_voice_profile(voice_id: str, data: UpdateVoiceProfileRequest, current_user: dict = Depends(get_current_user)):
    new_name = data.profileName.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Profile name cannot be empty")

    conn = get_db_connection()
    profile = conn.execute("SELECT id, user_id FROM voice_profiles WHERE id = ?", (voice_id,)).fetchone()
    if not profile:
        conn.close()
        raise HTTPException(status_code=404, detail="Voice profile not found")

    if profile["user_id"] and profile["user_id"] != current_user["id"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Not authorized to modify this profile")

    conn.execute("UPDATE voice_profiles SET profile_name = ? WHERE id = ?", (new_name, voice_id))
    conn.commit()
    conn.close()

    return {"message": "Voice profile renamed successfully", "profileName": new_name}
