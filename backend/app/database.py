import json
import shutil
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Dict, List, Optional, Union
import uuid
from app.config import DB_PATH, PROFILES_DIR, TRAINED_MODELS_DIR

DEFAULT_PROJECT_MILESTONES = [
    ("Week 1", "Requirements Analysis & SRS Finalization", 100, "Completed", "10 Sep 2026", 1),
    ("Week 2", "System Design & Architecture Blueprint", 100, "Completed", "19 Sep 2026", 2),
    ("Week 3", "Audio Preprocessing (24 kHz, STFT Gate, VAD, SNR)", 100, "Completed", "30 Sep 2026", 3),
    ("Week 4", "WeSpeaker ResNet34-LM 256-dim Speaker Embeddings", 100, "Completed", "15 Oct 2026", 4),
    ("Week 5", "Pocket-TTS Flow-LM + Mimi Neural Codec Integration", 100, "Completed", "25 Oct 2026", 5),
    ("Week 6", "User Interface & Full-Stack Integration", 100, "Completed", "01 Nov 2026", 6),
    ("Week 7", "Acceptance Testing, Performance & JWT Session Security", 100, "Completed", "10 Nov 2026", 7),
    ("Week 8", "Final Release, Mid-Term Defense & Documentation", 95, "Active", "25 Nov 2026", 8),
]


def get_db_connection() -> sqlite3.Connection:
    """Create a configured SQLite connection with row access and foreign keys enabled."""
    conn = sqlite3.connect(DB_PATH, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn


@contextmanager
def get_db():
    """Context manager that commits on clean exit, rolls back on error, and always closes."""
    conn = get_db_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _ensure_columns(conn: sqlite3.Connection, table: str, columns: Dict[str, str]) -> None:
    """Safely add missing columns to an existing SQLite table without losing data."""
    existing = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    for col_name, col_def in columns.items():
        if col_name not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}")


def init_db() -> None:
    """Initialize database tables, apply safe migrations, and create indexes."""
    with get_db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")

        # Users Table
        conn.execute('''
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                is_active INTEGER NOT NULL DEFAULT 1,
                organization TEXT DEFAULT 'Personal Studio',
                failed_login_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until TIMESTAMP,
                token_version INTEGER NOT NULL DEFAULT 0,
                last_login TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

        _ensure_columns(conn, "users", {
            "role": "TEXT NOT NULL DEFAULT 'user'",
            "is_active": "INTEGER NOT NULL DEFAULT 1",
            "organization": "TEXT DEFAULT 'Personal Studio'",
            "failed_login_attempts": "INTEGER NOT NULL DEFAULT 0",
            "locked_until": "TIMESTAMP",
            "token_version": "INTEGER NOT NULL DEFAULT 0",
            "last_login": "TIMESTAMP",
            "updated_at": "TIMESTAMP",
        })
        conn.execute(
            "UPDATE users SET updated_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP)"
        )

        # User Sessions / Refresh Tokens Table
        conn.execute('''
            CREATE TABLE IF NOT EXISTS user_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                refresh_token_hash TEXT NOT NULL,
                previous_refresh_token_hash TEXT,
                device_info TEXT DEFAULT 'Web Browser',
                ip_address TEXT,
                is_revoked INTEGER NOT NULL DEFAULT 0,
                expires_at TIMESTAMP NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            )
        ''')
        _ensure_columns(conn, "user_sessions", {
            "previous_refresh_token_hash": "TEXT",
        })

        # Studio User Preferences (Theme + Synthesis Defaults persisted in DB)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS user_preferences (
                user_id TEXT PRIMARY KEY,
                theme TEXT NOT NULL DEFAULT 'light',
                default_stability REAL NOT NULL DEFAULT 0.65,
                default_similarity_boost REAL NOT NULL DEFAULT 0.75,
                default_speed REAL NOT NULL DEFAULT 1.0,
                default_pitch_shift REAL NOT NULL DEFAULT 0.0,
                default_clarity_enhance INTEGER NOT NULL DEFAULT 1,
                active_voice_id TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            )
        ''')

        # Password Reset Tokens / OTPs Table
        conn.execute('''
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                email TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                reset_token_hash TEXT,
                attempts INTEGER NOT NULL DEFAULT 0,
                is_used INTEGER NOT NULL DEFAULT 0,
                expires_at TIMESTAMP NOT NULL,
                used_at TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            )
        ''')

        # Voice Samples (Uploaded raw audio)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS voice_samples (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                filename TEXT NOT NULL,
                filepath TEXT NOT NULL,
                original_name TEXT,
                duration REAL DEFAULT 0,
                sample_rate INTEGER DEFAULT 0,
                status TEXT DEFAULT 'uploaded',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            )
        ''')

        # Processed Audio (Cleaned, normalized, trimmed)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS processed_audio (
                id TEXT PRIMARY KEY,
                sample_id TEXT NOT NULL,
                user_id TEXT,
                filepath TEXT NOT NULL,
                snr_db REAL DEFAULT 0,
                raw_duration REAL DEFAULT 0,
                duration REAL DEFAULT 0,
                active_speech_sec REAL DEFAULT 0,
                sample_rate INTEGER DEFAULT 24000,
                rms_energy REAL DEFAULT 0,
                quality_verdict TEXT DEFAULT 'Good',
                status TEXT DEFAULT 'processed',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (sample_id) REFERENCES voice_samples (id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            )
        ''')
        _ensure_columns(conn, "processed_audio", {
            "user_id": "TEXT",
            "raw_duration": "REAL DEFAULT 0",
            "active_speech_sec": "REAL DEFAULT 0",
            "rms_energy": "REAL DEFAULT 0",
            "quality_verdict": "TEXT DEFAULT 'Good'",
        })

        # Voice Profiles (Trained neural voice clones)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS voice_profiles (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                sample_id TEXT NOT NULL,
                profile_name TEXT,
                description TEXT DEFAULT '',
                embedding_json TEXT,
                pitch_mean REAL DEFAULT 0,
                pitch_std REAL DEFAULT 0,
                gender_est TEXT DEFAULT 'neutral',
                vocal_type TEXT DEFAULT 'Baritone',
                tempo REAL DEFAULT 1.0,
                sample_count INTEGER DEFAULT 1,
                active_speech_sec REAL DEFAULT 0,
                snr_db REAL DEFAULT 0,
                consistency_score REAL DEFAULT 0,
                training_loss REAL DEFAULT 0,
                training_epochs INTEGER DEFAULT 0,
                model_dir TEXT,
                reference_audio_path TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
                FOREIGN KEY (sample_id) REFERENCES voice_samples (id) ON DELETE CASCADE
            )
        ''')

        _ensure_columns(conn, "voice_profiles", {
            "description": "TEXT DEFAULT ''",
            "vocal_type": "TEXT DEFAULT 'Baritone'",
            "sample_count": "INTEGER DEFAULT 1",
            "active_speech_sec": "REAL DEFAULT 0",
            "snr_db": "REAL DEFAULT 0",
            "consistency_score": "REAL DEFAULT 0",
            "training_loss": "REAL DEFAULT 0",
            "training_epochs": "INTEGER DEFAULT 0",
            "model_dir": "TEXT",
            "reference_audio_path": "TEXT",
        })

        # Multi-Sample Links per Voice Profile (Tracks every sample used in training/retraining)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS voice_profile_samples (
                id TEXT PRIMARY KEY,
                voice_id TEXT NOT NULL,
                sample_id TEXT NOT NULL,
                processed_audio_id TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (voice_id) REFERENCES voice_profiles (id) ON DELETE CASCADE,
                FOREIGN KEY (sample_id) REFERENCES voice_samples (id) ON DELETE CASCADE,
                FOREIGN KEY (processed_audio_id) REFERENCES processed_audio (id) ON DELETE CASCADE
            )
        ''')

        # Voice Training Runs (Full ML telemetry, loss curves, and acoustic metrics in DB)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS voice_training_runs (
                id TEXT PRIMARY KEY,
                voice_id TEXT NOT NULL,
                user_id TEXT,
                run_type TEXT NOT NULL DEFAULT 'initial',
                sample_count INTEGER DEFAULT 1,
                epochs INTEGER DEFAULT 25,
                initial_loss REAL DEFAULT 0,
                final_loss REAL DEFAULT 0,
                loss_curve_json TEXT,
                segment_count INTEGER DEFAULT 1,
                kept_segments INTEGER DEFAULT 1,
                consistency_score REAL DEFAULT 0,
                training_time_sec REAL DEFAULT 0,
                spectral_json TEXT,
                pitch_json TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (voice_id) REFERENCES voice_profiles (id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            )
        ''')

        # Speech Generation Requests
        conn.execute('''
            CREATE TABLE IF NOT EXISTS speech_requests (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                voice_id TEXT NOT NULL,
                input_text TEXT NOT NULL,
                audio_url TEXT NOT NULL,
                filepath TEXT NOT NULL,
                generation_time_sec REAL DEFAULT 0,
                similarity_score REAL DEFAULT 0.0,
                duration_sec REAL DEFAULT 0,
                model_used TEXT DEFAULT 'Pocket-TTS Flow-LM',
                stability REAL DEFAULT 0.65,
                similarity_boost REAL DEFAULT 0.75,
                speed REAL DEFAULT 1.0,
                pitch_shift REAL DEFAULT 0.0,
                clarity_enhance INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
                FOREIGN KEY (voice_id) REFERENCES voice_profiles (id) ON DELETE CASCADE
            )
        ''')

        _ensure_columns(conn, "speech_requests", {
            "duration_sec": "REAL DEFAULT 0",
            "model_used": "TEXT DEFAULT 'Pocket-TTS Flow-LM'",
            "stability": "REAL DEFAULT 0.65",
            "similarity_boost": "REAL DEFAULT 0.75",
            "speed": "REAL DEFAULT 1.0",
            "pitch_shift": "REAL DEFAULT 0.0",
            "clarity_enhance": "INTEGER DEFAULT 1",
        })

        # System Logs
        conn.execute('''
            CREATE TABLE IF NOT EXISTS system_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                user_id TEXT,
                details TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')
        _ensure_columns(conn, "system_logs", {"user_id": "TEXT"})

        # Project Milestones & Roadmap (persisted in SQLite)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS project_milestones (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                week TEXT UNIQUE NOT NULL,
                phase TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'Planned',
                target_date TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0
            )
        ''')

        # Remove any legacy preset library entries or starter sample catalog from database
        conn.execute("DROP TABLE IF EXISTS sample_voices")
        conn.execute("DELETE FROM voice_profiles WHERE id LIKE 'preset-%' OR user_id IS NULL")
        conn.execute("DELETE FROM voice_samples WHERE id = 'sample_preset'")

        # Helpful lookup indexes
        conn.execute("CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, is_revoked)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_reset_user ON password_reset_tokens(user_id, is_used)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_reset_email ON password_reset_tokens(email)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_samples_user ON voice_samples(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_processed_user ON processed_audio(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_profiles_user ON voice_profiles(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_profile_samples_voice ON voice_profile_samples(voice_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_training_runs_voice ON voice_training_runs(voice_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_speech_user ON speech_requests(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_logs_created ON system_logs(created_at DESC)")

        _seed_and_backfill_db(conn)


def _seed_and_backfill_db(conn: sqlite3.Connection) -> None:
    """Seed catalog tables and backfill legacy rows so every record lives in SQLite."""
    # 1. Seed project_milestones if empty
    milestone_count = conn.execute("SELECT COUNT(*) FROM project_milestones").fetchone()[0]
    if milestone_count == 0:
        conn.executemany(
            """
            INSERT OR IGNORE INTO project_milestones (week, phase, progress, status, target_date, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            DEFAULT_PROJECT_MILESTONES,
        )

    # 3. Ensure every existing user has a user_preferences record
    conn.execute(
        """
        INSERT OR IGNORE INTO user_preferences (user_id, theme)
        SELECT id, 'light' FROM users
        """
    )

    # 4. Backfill processed_audio.user_id and durations from voice_samples
    conn.execute(
        """
        UPDATE processed_audio
        SET user_id = (
            SELECT vs.user_id FROM voice_samples vs WHERE vs.id = processed_audio.sample_id
        )
        WHERE user_id IS NULL
        """
    )

    # 5. Backfill voice_profile_samples for legacy voice_profiles
    missing_vps = conn.execute(
        """
        SELECT vp.id AS voice_id, vp.sample_id,
               (SELECT pa.id FROM processed_audio pa WHERE pa.sample_id = vp.sample_id ORDER BY pa.created_at DESC LIMIT 1) AS proc_id
        FROM voice_profiles vp
        WHERE NOT EXISTS (SELECT 1 FROM voice_profile_samples vps WHERE vps.voice_id = vp.id)
        """
    ).fetchall()
    for row in missing_vps:
        if row["proc_id"]:
            conn.execute(
                """
                INSERT INTO voice_profile_samples (id, voice_id, sample_id, processed_audio_id)
                VALUES (?, ?, ?, ?)
                """,
                (str(uuid.uuid4()), row["voice_id"], row["sample_id"], row["proc_id"]),
            )

    # 6. Backfill voice_training_runs for legacy voice_profiles
    missing_runs = conn.execute(
        """
        SELECT vp.*
        FROM voice_profiles vp
        WHERE NOT EXISTS (SELECT 1 FROM voice_training_runs vtr WHERE vtr.voice_id = vp.id)
        """
    ).fetchall()
    for vp in missing_runs:
        meta_path = TRAINED_MODELS_DIR / vp["id"] / "metadata.json"
        meta = {}
        if meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
            except Exception:
                meta = {}
        tm = meta.get("training_metrics") or {}
        loss_curve = tm.get("loss_curve") or []
        conn.execute(
            """
            INSERT INTO voice_training_runs (
                id, voice_id, user_id, run_type, sample_count, epochs, initial_loss, final_loss,
                loss_curve_json, segment_count, kept_segments, consistency_score,
                training_time_sec, spectral_json, pitch_json, created_at
            ) VALUES (?, ?, ?, 'initial', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
            """,
            (
                str(uuid.uuid4()),
                vp["id"],
                vp["user_id"],
                vp["sample_count"] or 1,
                tm.get("epochs") or vp["training_epochs"] or 25,
                tm.get("initial_loss") or (loss_curve[0] if loss_curve else 0.0),
                tm.get("final_loss") or vp["training_loss"] or (loss_curve[-1] if loss_curve else 0.0),
                json.dumps(loss_curve),
                tm.get("segment_count") or 1,
                tm.get("kept_segments") or 1,
                tm.get("intra_speaker_consistency") or vp["consistency_score"] or 0.0,
                tm.get("training_time_sec") or 0.0,
                json.dumps(meta.get("spectral") or {}),
                json.dumps(meta.get("pitch") or {"f0_mean": vp["pitch_mean"], "f0_std": vp["pitch_std"], "gender_est": vp["gender_est"]}),
                vp["created_at"],
            ),
        )


def cascade_delete_user_data(conn: sqlite3.Connection, user_id: str) -> List[Path]:
    """
    Delete a user and all associated DB records in dependency order.
    Returns disk file/directory paths that should be unlinked after commit.
    """
    files_to_delete: List[Path] = []

    speech_rows = conn.execute(
        "SELECT filepath FROM speech_requests WHERE user_id = ?", (user_id,)
    ).fetchall()
    files_to_delete.extend(Path(r["filepath"]) for r in speech_rows if r["filepath"])

    profile_rows = conn.execute(
        "SELECT id, model_dir FROM voice_profiles WHERE user_id = ?", (user_id,)
    ).fetchall()
    profile_ids = [r["id"] for r in profile_rows]
    if profile_ids:
        p_placeholders = ",".join("?" for _ in profile_ids)
        cascaded_speech = conn.execute(
            f"SELECT filepath FROM speech_requests WHERE voice_id IN ({p_placeholders})",
            profile_ids,
        ).fetchall()
        files_to_delete.extend(Path(r["filepath"]) for r in cascaded_speech if r["filepath"])
    for r in profile_rows:
        files_to_delete.append(PROFILES_DIR / f"{r['id']}.json")
        files_to_delete.append(TRAINED_MODELS_DIR / r["id"])
        if r["model_dir"]:
            files_to_delete.append(Path(r["model_dir"]))

    sample_rows = conn.execute(
        "SELECT id, filepath FROM voice_samples WHERE user_id = ?", (user_id,)
    ).fetchall()
    sample_ids = [r["id"] for r in sample_rows]
    files_to_delete.extend(Path(r["filepath"]) for r in sample_rows if r["filepath"])

    if sample_ids:
        placeholders = ",".join("?" for _ in sample_ids)
        proc_rows = conn.execute(
            f"SELECT filepath FROM processed_audio WHERE sample_id IN ({placeholders})",
            sample_ids,
        ).fetchall()
        files_to_delete.extend(Path(r["filepath"]) for r in proc_rows if r["filepath"])
        conn.execute(
            f"DELETE FROM processed_audio WHERE sample_id IN ({placeholders})",
            sample_ids,
        )

    if profile_ids:
        p_placeholders = ",".join("?" for _ in profile_ids)
        conn.execute(
            f"DELETE FROM voice_profile_samples WHERE voice_id IN ({p_placeholders})",
            profile_ids,
        )
        conn.execute(
            f"DELETE FROM voice_training_runs WHERE voice_id IN ({p_placeholders})",
            profile_ids,
        )

    conn.execute("DELETE FROM speech_requests WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM voice_training_runs WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM voice_profiles WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM voice_samples WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM password_reset_tokens WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM user_preferences WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM user_sessions WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM users WHERE id = ?", (user_id,))

    return files_to_delete


def unlink_files_safely(paths: List[Path]) -> None:
    """Best-effort removal of orphaned files and model directories on disk."""
    for path in paths:
        try:
            if not path or not path.exists():
                continue
            if path.is_dir():
                shutil.rmtree(path, ignore_errors=True)
            elif path.is_file():
                path.unlink()
        except OSError:
            pass


def log_event(event_type: str, details: Union[dict, str], user_id: Optional[str] = None) -> None:
    """Persist an audit log entry in system_logs."""
    try:
        detail_str = json.dumps(details) if isinstance(details, dict) else str(details)
        with get_db() as conn:
            conn.execute(
                "INSERT INTO system_logs (event_type, user_id, details) VALUES (?, ?, ?)",
                (event_type, user_id, detail_str),
            )
    except Exception as exc:
        print(f"Failed to log event: {exc}")
