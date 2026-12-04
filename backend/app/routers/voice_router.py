import json
from pathlib import Path
from typing import List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.auth import get_current_user, to_utc_iso
from app.config import PROFILES_DIR, TRAINED_MODELS_DIR
from app.database import get_db, log_event, unlink_files_safely
from app.services.speaker_encoder import SpeakerEncoder

router = APIRouter(prefix="/voice", tags=["Voice Training & Cloning"])


class TrainVoiceRequest(BaseModel):
    processedAudioIds: Optional[List[str]] = None
    processedAudioId: Optional[str] = None
    profileName: str = Field(default="My Cloned Voice", min_length=1, max_length=100)
    description: Optional[str] = Field(default="", max_length=250)


class RetrainVoiceRequest(BaseModel):
    processedAudioIds: List[str] = Field(..., min_length=1)


class UpdateVoiceProfileRequest(BaseModel):
    profileName: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=250)


def _run_training(
    processed_ids: List[str],
    voice_id: str,
    profile_name: str,
    description: str,
    current_user: dict,
    is_retrain: bool = False,
    existing_ref_path: Optional[Path] = None,
):
    if not processed_ids:
        raise HTTPException(status_code=400, detail="At least one processed audio ID is required")

    user_id = current_user["id"]
    audio_paths: List[Path] = []
    primary_sample_id: Optional[str] = None
    sample_names: List[str] = []

    if existing_ref_path and existing_ref_path.exists():
        audio_paths.append(existing_ref_path)

    with get_db() as conn:
        processed_records = []
        for pid in processed_ids:
            proc = conn.execute(
                """
                SELECT pa.*, vs.user_id AS sample_user_id, vs.original_name AS original_name
                FROM processed_audio pa
                JOIN voice_samples vs ON pa.sample_id = vs.id
                WHERE pa.id = ?
                """,
                (pid,),
            ).fetchone()
            if not proc:
                raise HTTPException(status_code=404, detail=f"Processed audio '{pid}' not found")
            if (
                proc["sample_user_id"]
                and proc["sample_user_id"] != user_id
                and current_user.get("role") != "admin"
            ):
                raise HTTPException(status_code=403, detail="Not authorized to use this audio sample")

            proc_path = Path(proc["filepath"])
            if not proc_path.exists():
                raise HTTPException(status_code=404, detail="Processed audio file missing on disk")

            if primary_sample_id is None:
                primary_sample_id = proc["sample_id"]
            if proc["original_name"]:
                sample_names.append(proc["original_name"])
            audio_paths.append(proc_path)
            processed_records.append((pid, proc["sample_id"]))

    try:
        profile_data = SpeakerEncoder.train_voice_model(
            voice_id=voice_id,
            audio_paths=audio_paths,
            profile_name=profile_name.strip(),
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Voice model training failed: {str(exc)}")

    profile_data["description"] = (description or "").strip()
    profile_data["sample_names"] = sample_names

    profile_json_path = PROFILES_DIR / f"{voice_id}.json"
    profile_json_path.write_text(json.dumps(profile_data, indent=2), encoding="utf-8")

    tm = profile_data["training_metrics"]
    vocal_type = profile_data.get("vocal_type") or _vocal_type_from_pitch(profile_data["pitch"]["f0_mean"])
    with get_db() as conn:
        if is_retrain:
            conn.execute(
                """
                UPDATE voice_profiles
                SET embedding_json = ?, pitch_mean = ?, pitch_std = ?, gender_est = ?, vocal_type = ?, tempo = ?,
                    sample_count = sample_count + ?, active_speech_sec = ?, snr_db = ?,
                    consistency_score = ?, training_loss = ?, training_epochs = ?,
                    model_dir = ?, reference_audio_path = ?
                WHERE id = ?
                """,
                (
                    json.dumps(profile_data["embedding"]),
                    profile_data["pitch"]["f0_mean"],
                    profile_data["pitch"]["f0_std"],
                    profile_data["pitch"]["gender_est"],
                    vocal_type,
                    profile_data["tempo"],
                    len(processed_ids),
                    profile_data["active_speech_sec"],
                    profile_data["snr_db"],
                    tm["intra_speaker_consistency"],
                    tm["final_loss"],
                    tm["epochs"],
                    profile_data["model_dir"],
                    profile_data["reference_audio_path"],
                    voice_id,
                ),
            )
            updated_row = conn.execute(
                "SELECT sample_count FROM voice_profiles WHERE id = ?", (voice_id,)
            ).fetchone()
            if updated_row:
                profile_data["sample_count"] = updated_row["sample_count"]
        else:
            conn.execute(
                """
                INSERT INTO voice_profiles (
                    id, user_id, sample_id, profile_name, description, embedding_json,
                    pitch_mean, pitch_std, gender_est, vocal_type, tempo,
                    sample_count, active_speech_sec, snr_db, consistency_score,
                    training_loss, training_epochs, model_dir, reference_audio_path
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    voice_id,
                    user_id,
                    primary_sample_id,
                    profile_name.strip(),
                    (description or "").strip(),
                    json.dumps(profile_data["embedding"]),
                    profile_data["pitch"]["f0_mean"],
                    profile_data["pitch"]["f0_std"],
                    profile_data["pitch"]["gender_est"],
                    vocal_type,
                    profile_data["tempo"],
                    len(processed_ids),
                    profile_data["active_speech_sec"],
                    profile_data["snr_db"],
                    tm["intra_speaker_consistency"],
                    tm["final_loss"],
                    tm["epochs"],
                    profile_data["model_dir"],
                    profile_data["reference_audio_path"],
                ),
            )

        for pid, sid in processed_records:
            conn.execute(
                """
                INSERT INTO voice_profile_samples (id, voice_id, sample_id, processed_audio_id)
                VALUES (?, ?, ?, ?)
                """,
                (str(uuid.uuid4()), voice_id, sid, pid),
            )

        conn.execute(
            """
            INSERT INTO voice_training_runs (
                id, voice_id, user_id, run_type, sample_count, epochs, initial_loss, final_loss,
                loss_curve_json, segment_count, kept_segments, consistency_score,
                training_time_sec, spectral_json, pitch_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                voice_id,
                user_id,
                "retrain" if is_retrain else "initial",
                profile_data["sample_count"],
                tm["epochs"],
                tm.get("initial_loss", 0.0),
                tm.get("final_loss", 0.0),
                json.dumps(tm.get("loss_curve", [])),
                tm.get("segment_count", 1),
                tm.get("kept_segments", 1),
                tm.get("intra_speaker_consistency", 0.0),
                tm.get("training_time_sec", 0.0),
                json.dumps(profile_data.get("spectral", {})),
                json.dumps(profile_data.get("pitch", {})),
            ),
        )

    log_event(
        "VOICE_MODEL_RETRAINED" if is_retrain else "VOICE_MODEL_TRAINED",
        {
            "voice_id": voice_id,
            "samples": len(processed_ids),
            "consistency": tm["intra_speaker_consistency"],
            "final_loss": tm["final_loss"],
        },
        user_id=user_id,
    )
    return profile_data


def _vocal_type_from_pitch(pitch_mean: Optional[float]) -> str:
    f0 = float(pitch_mean or 140.0)
    if f0 <= 115.0:
        return "Deep Bass"
    if f0 <= 150.0:
        return "Baritone"
    if f0 <= 175.0:
        return "Tenor"
    if f0 <= 215.0:
        return "Alto"
    return "Soprano"


def _format_train_response(voice_id: str, profile_data: dict, base_url: str) -> dict:
    return {
        "voiceId": voice_id,
        "profileName": profile_data["profile_name"],
        "description": profile_data.get("description", ""),
        "gender": profile_data["pitch"]["gender_est"],
        "vocalType": profile_data.get("vocal_type", "Baritone"),
        "pitchStats": profile_data["pitch"],
        "spectralStats": profile_data["spectral"],
        "tempo": profile_data["tempo"],
        "sampleCount": profile_data["sample_count"],
        "activeSpeechSec": profile_data["active_speech_sec"],
        "snrDb": profile_data["snr_db"],
        "embedding": profile_data["embedding"],
        "embeddingDimensions": profile_data["embedding_dims"],
        "trainingMetrics": profile_data["training_metrics"],
        "referenceAudioUrl": f"{base_url}/api/audio/voice-sample/{voice_id}",
        "message": "Voice model trained and speaker conditioning state saved",
    }


@router.post("/train")
@router.post("/clone")
def train_voice_model(
    data: TrainVoiceRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Train a neural voice clone model from one or more preprocessed user audio samples."""
    ids = list(data.processedAudioIds or [])
    if data.processedAudioId and data.processedAudioId not in ids:
        ids.append(data.processedAudioId)

    voice_id = str(uuid.uuid4())
    profile_data = _run_training(
        processed_ids=ids,
        voice_id=voice_id,
        profile_name=data.profileName,
        description=data.description or "",
        current_user=current_user,
        is_retrain=False,
    )
    base_url = str(request.base_url).rstrip("/")
    return _format_train_response(voice_id, profile_data, base_url)


@router.post("/profiles/{voice_id}/retrain")
def retrain_voice_model(
    voice_id: str,
    data: RetrainVoiceRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Add new voice sample(s) to an existing voice clone and retrain its checkpoint."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM voice_profiles WHERE id = ?", (voice_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Voice profile not found")
        if row["user_id"] != current_user["id"] and current_user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Not authorized to retrain this voice")

    existing_ref = (
        Path(row["reference_audio_path"])
        if row["reference_audio_path"]
        else (TRAINED_MODELS_DIR / voice_id / "reference.wav")
    )
    profile_data = _run_training(
        processed_ids=data.processedAudioIds,
        voice_id=voice_id,
        profile_name=row["profile_name"] or "My Cloned Voice",
        description=row["description"] or "",
        current_user=current_user,
        is_retrain=True,
        existing_ref_path=existing_ref,
    )
    base_url = str(request.base_url).rstrip("/")
    return _format_train_response(voice_id, profile_data, base_url)


@router.get("/profiles")
def get_voice_profiles(request: Request, current_user: dict = Depends(get_current_user)):
    """List all custom-trained voice models belonging to the authenticated user."""
    base_url = str(request.base_url).rstrip("/")
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT
                p.id, p.profile_name, p.description, p.pitch_mean, p.pitch_std,
                p.gender_est, p.vocal_type, p.tempo, p.sample_count, p.active_speech_sec,
                p.snr_db, p.consistency_score, p.training_loss, p.training_epochs,
                p.created_at, s.original_name AS sampleName, s.id AS sampleId
            FROM voice_profiles p
            LEFT JOIN voice_samples s ON p.sample_id = s.id
            WHERE p.user_id = ?
            ORDER BY p.created_at DESC
            """,
            (current_user["id"],),
        ).fetchall()

    results = []
    for r in rows:
        item = dict(r)
        item["created_at"] = to_utc_iso(item.get("created_at"))
        item["referenceAudioUrl"] = f"{base_url}/api/audio/voice-sample/{item['id']}"
        item["embeddingDimensions"] = 256
        item["vocalType"] = item.get("vocal_type") or _vocal_type_from_pitch(item.get("pitch_mean"))
        results.append(item)
    return results


@router.get("/profiles/{voice_id}")
def get_voice_profile_detail(
    voice_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    base_url = str(request.base_url).rstrip("/")
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT id, user_id, profile_name, description, pitch_mean, pitch_std,
                   gender_est, vocal_type, tempo, sample_count, active_speech_sec, snr_db,
                   consistency_score, training_loss, training_epochs,
                   embedding_json, created_at
            FROM voice_profiles WHERE id = ?
            """,
            (voice_id,),
        ).fetchone()
        latest_run = conn.execute(
            """
            SELECT run_type, sample_count, epochs, initial_loss, final_loss, loss_curve_json,
                   segment_count, kept_segments, consistency_score, training_time_sec,
                   spectral_json, pitch_json, created_at
            FROM voice_training_runs
            WHERE voice_id = ?
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (voice_id,),
        ).fetchone()
        linked_samples = conn.execute(
            """
            SELECT vps.processed_audio_id AS processedAudioId, vps.sample_id AS sampleId,
                   vs.original_name AS originalName, pa.duration AS durationSec, pa.snr_db AS snrDb,
                   vps.created_at AS addedAt
            FROM voice_profile_samples vps
            LEFT JOIN voice_samples vs ON vps.sample_id = vs.id
            LEFT JOIN processed_audio pa ON vps.processed_audio_id = pa.id
            WHERE vps.voice_id = ?
            ORDER BY vps.created_at ASC
            """,
            (voice_id,),
        ).fetchall()

    if not row:
        raise HTTPException(status_code=404, detail="Voice profile not found")
    if row["user_id"] != current_user["id"] and current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Not authorized to view this profile")

    res = dict(row)
    res.pop("user_id", None)
    res["created_at"] = to_utc_iso(res.get("created_at"))
    res["referenceAudioUrl"] = f"{base_url}/api/audio/voice-sample/{voice_id}"
    res["vocalType"] = res.get("vocal_type") or _vocal_type_from_pitch(res.get("pitch_mean"))
    if res.get("embedding_json"):
        try:
            res["embedding"] = json.loads(res["embedding_json"])
        except Exception:
            res["embedding"] = []

    res["linkedSamples"] = [
        {**dict(ls), "addedAt": to_utc_iso(ls["addedAt"])} for ls in linked_samples
    ]

    if latest_run:
        try:
            res["trainingMetrics"] = {
                "engine": "Pocket-TTS Mimi + WeSpeaker ResNet34-LM",
                "run_type": latest_run["run_type"],
                "epochs": latest_run["epochs"],
                "initial_loss": latest_run["initial_loss"],
                "final_loss": latest_run["final_loss"],
                "loss_curve": json.loads(latest_run["loss_curve_json"] or "[]"),
                "segment_count": latest_run["segment_count"],
                "kept_segments": latest_run["kept_segments"],
                "intra_speaker_consistency": latest_run["consistency_score"],
                "training_time_sec": latest_run["training_time_sec"],
            }
            res["spectralStats"] = json.loads(latest_run["spectral_json"] or "{}")
            res["pitchStats"] = json.loads(latest_run["pitch_json"] or "{}")
        except Exception:
            pass

    if "trainingMetrics" not in res:
        meta_file = TRAINED_MODELS_DIR / voice_id / "metadata.json"
        if meta_file.exists():
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                res["trainingMetrics"] = meta.get("training_metrics")
                res["spectralStats"] = meta.get("spectral")
                res["pitchStats"] = meta.get("pitch")
            except Exception:
                pass
    return res


@router.patch("/profiles/{voice_id}")
def update_voice_profile(
    voice_id: str,
    data: UpdateVoiceProfileRequest,
    current_user: dict = Depends(get_current_user),
):
    new_name = data.profileName.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Profile name cannot be empty")

    with get_db() as conn:
        profile = conn.execute(
            "SELECT id, user_id, description FROM voice_profiles WHERE id = ?", (voice_id,)
        ).fetchone()
        if not profile:
            raise HTTPException(status_code=404, detail="Voice profile not found")
        if profile["user_id"] != current_user["id"] and current_user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Not authorized to modify this profile")

        new_desc = (
            data.description.strip()
            if data.description is not None
            else (profile["description"] or "")
        )
        conn.execute(
            "UPDATE voice_profiles SET profile_name = ?, description = ? WHERE id = ?",
            (new_name, new_desc, voice_id),
        )

    return {
        "message": "Voice profile updated successfully",
        "profileName": new_name,
        "description": new_desc,
    }


@router.delete("/profiles/{voice_id}")
def delete_voice_profile(voice_id: str, current_user: dict = Depends(get_current_user)):
    files_to_delete: List[Path] = []
    with get_db() as conn:
        profile = conn.execute(
            "SELECT id, user_id, model_dir FROM voice_profiles WHERE id = ?", (voice_id,)
        ).fetchone()
        if not profile:
            raise HTTPException(status_code=404, detail="Voice profile not found")
        if profile["user_id"] != current_user["id"] and current_user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Not authorized to delete this profile")

        cascaded_speech = conn.execute(
            "SELECT filepath FROM speech_requests WHERE voice_id = ?", (voice_id,)
        ).fetchall()
        files_to_delete.extend(Path(r["filepath"]) for r in cascaded_speech if r["filepath"])

        conn.execute("DELETE FROM voice_profiles WHERE id = ?", (voice_id,))

    files_to_delete.append(PROFILES_DIR / f"{voice_id}.json")
    files_to_delete.append(TRAINED_MODELS_DIR / voice_id)
    if profile["model_dir"]:
        files_to_delete.append(Path(profile["model_dir"]))
    unlink_files_safely(files_to_delete)

    log_event(
        "VOICE_PROFILE_DELETED",
        {"voice_id": voice_id, "user_id": current_user["id"]},
        user_id=current_user["id"],
    )
    return {"message": "Voice model deleted successfully"}
