import sqlite3
import json
from datetime import datetime
from app.config import DB_PATH

def get_db_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db_connection()
    cursor = conn.cursor()

    # Users Table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # Voice Samples (Uploaded raw audio)
    cursor.execute('''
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
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    ''')

    # Processed Audio (Cleaned, normalized, trimmed)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS processed_audio (
            id TEXT PRIMARY KEY,
            sample_id TEXT NOT NULL,
            filepath TEXT NOT NULL,
            snr_db REAL DEFAULT 0,
            duration REAL DEFAULT 0,
            sample_rate INTEGER DEFAULT 22050,
            status TEXT DEFAULT 'processed',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (sample_id) REFERENCES voice_samples (id)
        )
    ''')

    # Voice Profiles (Cloned speaker representation & embeddings)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS voice_profiles (
            id TEXT PRIMARY KEY,
            user_id TEXT,
            sample_id TEXT NOT NULL,
            profile_name TEXT,
            embedding_json TEXT,
            pitch_mean REAL DEFAULT 0,
            pitch_std REAL DEFAULT 0,
            gender_est TEXT DEFAULT 'neutral',
            tempo REAL DEFAULT 1.0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id),
            FOREIGN KEY (sample_id) REFERENCES voice_samples (id)
        )
    ''')

    # Speech Generation Requests
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS speech_requests (
            id TEXT PRIMARY KEY,
            user_id TEXT,
            voice_id TEXT NOT NULL,
            input_text TEXT NOT NULL,
            audio_url TEXT NOT NULL,
            filepath TEXT NOT NULL,
            generation_time_sec REAL DEFAULT 0,
            similarity_score REAL DEFAULT 0.95,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id),
            FOREIGN KEY (voice_id) REFERENCES voice_profiles (id)
        )
    ''')

    # System Logs
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS system_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            details TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    conn.commit()
    conn.close()

def log_event(event_type: str, details: dict or str):
    try:
        conn = get_db_connection()
        detail_str = json.dumps(details) if isinstance(details, dict) else str(details)
        conn.execute(
            "INSERT INTO system_logs (event_type, details) VALUES (?, ?)",
            (event_type, detail_str)
        )
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Failed to log event: {e}")
