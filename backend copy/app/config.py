import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BASE_DIR / "storage"

UPLOAD_DIR = STORAGE_DIR / "uploads"
PROCESSED_DIR = STORAGE_DIR / "processed"
PROFILES_DIR = STORAGE_DIR / "profiles"
GENERATED_DIR = STORAGE_DIR / "generated"
SAMPLE_VOICES_DIR = BASE_DIR / "sample_voices"

for directory in [UPLOAD_DIR, PROCESSED_DIR, PROFILES_DIR, GENERATED_DIR, SAMPLE_VOICES_DIR]:
    directory.mkdir(parents=True, exist_ok=True)

# Database
DB_PATH = BASE_DIR / "vocalclone.db"

# JWT Auth
SECRET_KEY = os.getenv("VOCALCLONE_SECRET_KEY", "vocalclone-secret-key-super-secure-token-2026")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

# Audio Processing Settings
TARGET_SAMPLE_RATE = 22050  # 22.05 kHz standard for speech synthesis
ALLOWED_EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".webm", ".flac"}
MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024  # 25 MB
