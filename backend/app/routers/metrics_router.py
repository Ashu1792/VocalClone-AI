from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse

from app.auth import get_current_user, parse_utc_timestamp, to_utc_iso
from app.config import BASE_DIR
from app.database import get_db

router = APIRouter(prefix="", tags=["System Health & Telemetry"])


def _find_report_file(filename: str) -> Optional[Path]:
    for candidate in (BASE_DIR.parent / filename, BASE_DIR / filename):
        if candidate.exists() and candidate.is_file():
            return candidate
    return None


@router.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "VocalClone AI Speech Synthesis Engine",
        "version": "2.0.0",
        "engine": "Pocket-TTS Flow-LM + WeSpeaker ResNet34-LM",
    }


@router.get("/report/pdf")
def download_pdf_report():
    pdf_path = _find_report_file("VocalClone_AI_MidTerm_Project_Report.pdf")
    if pdf_path:
        return FileResponse(
            str(pdf_path),
            media_type="application/pdf",
            filename="VocalClone_AI_MidTerm_Project_Report.pdf",
        )
    raise HTTPException(status_code=404, detail="PDF report not found")


@router.get("/report/docx")
def download_docx_report():
    docx_path = _find_report_file("VocalClone_AI_MidTerm_Project_Report.docx")
    if docx_path:
        return FileResponse(
            str(docx_path),
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            filename="VocalClone_AI_MidTerm_Project_Report.docx",
        )
    raise HTTPException(status_code=404, detail="DOCX report not found")


@router.get("/metrics")
def get_system_metrics():
    now = datetime.now(timezone.utc)
    with get_db() as conn:
        total_users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        active_users = conn.execute("SELECT COUNT(*) FROM users WHERE is_active = 1").fetchone()[0]
        session_rows = conn.execute(
            "SELECT expires_at FROM user_sessions WHERE is_revoked = 0"
        ).fetchall()
        active_sessions = sum(
            1
            for r in session_rows
            if not (exp := parse_utc_timestamp(r["expires_at"])) or exp >= now
        )
        total_samples = conn.execute("SELECT COUNT(*) FROM voice_samples").fetchone()[0]
        total_processed = conn.execute("SELECT COUNT(*) FROM processed_audio").fetchone()[0]
        total_profiles = conn.execute("SELECT COUNT(*) FROM voice_profiles").fetchone()[0]
        total_training_runs = conn.execute("SELECT COUNT(*) FROM voice_training_runs").fetchone()[0]
        total_generations = conn.execute("SELECT COUNT(*) FROM speech_requests").fetchone()[0]
        total_logs = conn.execute("SELECT COUNT(*) FROM system_logs").fetchone()[0]

        avg_stats = conn.execute(
            "SELECT AVG(generation_time_sec), AVG(similarity_score) FROM speech_requests"
        ).fetchone()
        avg_snr_row = conn.execute(
            "SELECT AVG(snr_db) FROM processed_audio WHERE snr_db > 0"
        ).fetchone()
        milestone_rows = conn.execute(
            """
            SELECT week, phase, progress, status, target_date AS date
            FROM project_milestones
            ORDER BY sort_order ASC, id ASC
            """
        ).fetchall()

    avg_gen_time = round(avg_stats[0] or 0.0, 2)
    avg_similarity = round((avg_stats[1] or 0.0) * 100, 1)
    avg_snr = round(avg_snr_row[0] or 0.0, 1)
    roadmap = [dict(r) for r in milestone_rows]

    return {
        "engine": {
            "synthesizer": "Pocket-TTS 100M Flow-LM + Mimi Neural Codec (24 kHz)",
            "speaker_encoder": "WeSpeaker ResNet34-LM (256-dim VoxCeleb)",
            "spectral_adapter": "64-Band Log-Mel Envelope Optimizer",
        },
        "academicInfo": {
            "institution": "GLA University, Mathura",
            "department": "Department of Computer Science Engineering & Applications",
            "course": "B.Tech CSE (AIML) (III Year – VI Sem) (2026-27)",
            "teamName": "VOCAL TECH (T-25)",
            "teamLeader": "Ashu Pal (UR: 2415500110)",
            "teamMember": "Hemant Raj (UR: 2415500193)",
            "mentor": "Sir Mohmmad Jari (Assistant Professor, Dept of CSEA)",
        },
        "reportsAvailable": {
            "pdf": _find_report_file("VocalClone_AI_MidTerm_Project_Report.pdf") is not None,
            "docx": _find_report_file("VocalClone_AI_MidTerm_Project_Report.docx") is not None,
        },
        "kpis": {
            "average_speech_generation_time_sec": avg_gen_time,
            "average_voice_similarity_pct": avg_similarity,
            "average_audio_snr_db": avg_snr,
            "speaker_embedding_dimensions": 256,
            "output_sample_rate": 24000,
            "target_slo_seconds": 10.0,
            "system_availability": "100% Local ONNX",
        },
        "counts": {
            "total_registered_users": total_users,
            "active_users": active_users,
            "active_sessions": active_sessions,
            "voice_samples_uploaded": total_samples,
            "processed_audio_records": total_processed,
            "voice_profiles_cloned": total_profiles,
            "voice_training_runs": total_training_runs,
            "speech_audio_synthesized": total_generations,
            "audit_log_entries": total_logs,
        },
        "roadmap": roadmap,
    }


@router.get("/records")
def get_database_records(
    request: Request,
    scope: Literal["mine", "all"] = Query(default="mine"),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: dict = Depends(get_current_user),
):
    """Return every SQLite database table's records (scoped to current user, or all for admins)."""
    is_admin = current_user.get("role") == "admin"
    effective_scope = "all" if (scope == "all" and is_admin) else "mine"
    user_id = current_user["id"]
    base_url = str(request.base_url).rstrip("/")

    with get_db() as conn:
        if effective_scope == "all":
            samples = conn.execute(
                """
                SELECT vs.id, vs.user_id, vs.original_name, vs.filename, vs.duration,
                       vs.sample_rate, vs.status, vs.created_at, u.name AS user_name, u.email AS user_email
                FROM voice_samples vs
                LEFT JOIN users u ON vs.user_id = u.id
                ORDER BY vs.created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            processed = conn.execute(
                """
                SELECT pa.id, pa.sample_id, pa.user_id, pa.snr_db, pa.raw_duration, pa.duration,
                       pa.active_speech_sec, pa.sample_rate, pa.rms_energy, pa.quality_verdict,
                       pa.status, pa.created_at, vs.original_name
                FROM processed_audio pa
                LEFT JOIN voice_samples vs ON pa.sample_id = vs.id
                ORDER BY pa.created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            profiles = conn.execute(
                """
                SELECT vp.id, vp.user_id, vp.profile_name, vp.description, vp.pitch_mean,
                       vp.gender_est, vp.vocal_type, vp.tempo, vp.sample_count,
                       vp.active_speech_sec, vp.snr_db, vp.consistency_score,
                       vp.training_loss, vp.training_epochs, vp.created_at,
                       u.name AS user_name, u.email AS user_email
                FROM voice_profiles vp
                LEFT JOIN users u ON vp.user_id = u.id
                ORDER BY vp.created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            training_runs = conn.execute(
                """
                SELECT vtr.id, vtr.voice_id, vtr.user_id, vtr.run_type, vtr.sample_count,
                       vtr.epochs, vtr.initial_loss, vtr.final_loss, vtr.segment_count,
                       vtr.kept_segments, vtr.consistency_score, vtr.training_time_sec,
                       vtr.created_at, vp.profile_name
                FROM voice_training_runs vtr
                LEFT JOIN voice_profiles vp ON vtr.voice_id = vp.id
                ORDER BY vtr.created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            speeches = conn.execute(
                """
                SELECT sr.id, sr.user_id, sr.voice_id, sr.input_text, sr.generation_time_sec,
                       sr.similarity_score, sr.duration_sec, sr.model_used, sr.stability,
                       sr.similarity_boost, sr.speed, sr.pitch_shift, sr.clarity_enhance,
                       sr.created_at, vp.profile_name, u.email AS user_email
                FROM speech_requests sr
                LEFT JOIN voice_profiles vp ON sr.voice_id = vp.id
                LEFT JOIN users u ON sr.user_id = u.id
                ORDER BY sr.created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            sessions = conn.execute(
                """
                SELECT us.id, us.user_id, us.device_info, us.ip_address, us.is_revoked,
                       us.expires_at, us.created_at, us.last_used_at, u.email AS user_email
                FROM user_sessions us
                LEFT JOIN users u ON us.user_id = u.id
                ORDER BY us.created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            logs = conn.execute(
                """
                SELECT l.id, l.event_type, l.user_id, l.details, l.created_at, u.email AS user_email
                FROM system_logs l
                LEFT JOIN users u ON l.user_id = u.id
                ORDER BY l.id DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
        else:
            samples = conn.execute(
                """
                SELECT id, user_id, original_name, filename, duration, sample_rate, status, created_at
                FROM voice_samples WHERE user_id = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
            processed = conn.execute(
                """
                SELECT pa.id, pa.sample_id, pa.user_id, pa.snr_db, pa.raw_duration, pa.duration,
                       pa.active_speech_sec, pa.sample_rate, pa.rms_energy, pa.quality_verdict,
                       pa.status, pa.created_at, vs.original_name
                FROM processed_audio pa
                LEFT JOIN voice_samples vs ON pa.sample_id = vs.id
                WHERE pa.user_id = ? OR vs.user_id = ?
                ORDER BY pa.created_at DESC LIMIT ?
                """,
                (user_id, user_id, limit),
            ).fetchall()
            profiles = conn.execute(
                """
                SELECT id, user_id, profile_name, description, pitch_mean, gender_est, vocal_type,
                       tempo, sample_count, active_speech_sec, snr_db, consistency_score,
                       training_loss, training_epochs, created_at
                FROM voice_profiles WHERE user_id = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
            training_runs = conn.execute(
                """
                SELECT vtr.id, vtr.voice_id, vtr.user_id, vtr.run_type, vtr.sample_count,
                       vtr.epochs, vtr.initial_loss, vtr.final_loss, vtr.segment_count,
                       vtr.kept_segments, vtr.consistency_score, vtr.training_time_sec,
                       vtr.created_at, vp.profile_name
                FROM voice_training_runs vtr
                LEFT JOIN voice_profiles vp ON vtr.voice_id = vp.id
                WHERE vtr.user_id = ?
                ORDER BY vtr.created_at DESC LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
            speeches = conn.execute(
                """
                SELECT sr.id, sr.user_id, sr.voice_id, sr.input_text, sr.generation_time_sec,
                       sr.similarity_score, sr.duration_sec, sr.model_used, sr.stability,
                       sr.similarity_boost, sr.speed, sr.pitch_shift, sr.clarity_enhance,
                       sr.created_at, vp.profile_name
                FROM speech_requests sr
                LEFT JOIN voice_profiles vp ON sr.voice_id = vp.id
                WHERE sr.user_id = ?
                ORDER BY sr.created_at DESC LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
            sessions = conn.execute(
                """
                SELECT id, user_id, device_info, ip_address, is_revoked,
                       expires_at, created_at, last_used_at
                FROM user_sessions WHERE user_id = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
            logs = conn.execute(
                """
                SELECT id, event_type, user_id, details, created_at
                FROM system_logs WHERE user_id = ?
                ORDER BY id DESC LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()

        table_totals = {
            "users": conn.execute("SELECT COUNT(*) FROM users").fetchone()[0],
            "user_sessions": conn.execute("SELECT COUNT(*) FROM user_sessions").fetchone()[0],
            "user_preferences": conn.execute("SELECT COUNT(*) FROM user_preferences").fetchone()[0],
            "voice_samples": conn.execute("SELECT COUNT(*) FROM voice_samples").fetchone()[0],
            "processed_audio": conn.execute("SELECT COUNT(*) FROM processed_audio").fetchone()[0],
            "voice_profiles": conn.execute("SELECT COUNT(*) FROM voice_profiles").fetchone()[0],
            "voice_profile_samples": conn.execute("SELECT COUNT(*) FROM voice_profile_samples").fetchone()[0],
            "voice_training_runs": conn.execute("SELECT COUNT(*) FROM voice_training_runs").fetchone()[0],
            "speech_requests": conn.execute("SELECT COUNT(*) FROM speech_requests").fetchone()[0],
            "system_logs": conn.execute("SELECT COUNT(*) FROM system_logs").fetchone()[0],
            "project_milestones": conn.execute("SELECT COUNT(*) FROM project_milestones").fetchone()[0],
        }

    def _fmt_rows(rows, ts_fields=("created_at", "last_used_at", "expires_at"), audio_url_prefix=None):
        out = []
        for r in rows:
            item = dict(r)
            for tf in ts_fields:
                if tf in item:
                    item[tf] = to_utc_iso(item[tf])
            if audio_url_prefix and item.get("id"):
                item["audioUrl"] = f"{audio_url_prefix}{item['id']}"
            out.append(item)
        return out

    return {
        "scope": effective_scope,
        "canViewAll": is_admin,
        "tableTotals": table_totals,
        "voiceSamples": _fmt_rows(samples, audio_url_prefix=f"{base_url}/api/audio/output?audioId="),
        "processedAudio": _fmt_rows(processed, audio_url_prefix=f"{base_url}/api/audio/output?audioId="),
        "voiceProfiles": _fmt_rows(profiles, audio_url_prefix=f"{base_url}/api/audio/voice-sample/"),
        "trainingRuns": _fmt_rows(training_runs),
        "speechRequests": _fmt_rows(speeches, audio_url_prefix=f"{base_url}/api/audio/output?audioId="),
        "sessions": _fmt_rows(sessions),
        "systemLogs": _fmt_rows(logs),
    }
