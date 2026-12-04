
import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

# Base project directory
BASE_DIR = Path(__file__).resolve().parent.parent

# Load local environment variables
load_dotenv(BASE_DIR / ".env")

# Persistent storage configuration
# Local computer: backend/storage
# Render: /var/data/storage
STORAGE_DIR = Path(
    os.getenv("VOCALCLONE_STORAGE_DIR", str(BASE_DIR / "storage"))
)

UPLOAD_DIR = STORAGE_DIR / "uploads"
PROCESSED_DIR = STORAGE_DIR / "processed"
PROFILES_DIR = STORAGE_DIR / "profiles"
TRAINED_MODELS_DIR = STORAGE_DIR / "trained_models"
GENERATED_DIR = STORAGE_DIR / "generated"

# AI model directory
MODELS_DIR = Path(
    os.getenv("VOCALCLONE_MODELS_DIR", str(BASE_DIR / "models"))
)

# Create required directories
for directory in [
    STORAGE_DIR,
    UPLOAD_DIR,
    PROCESSED_DIR,
    PROFILES_DIR,
    TRAINED_MODELS_DIR,
    GENERATED_DIR,
    MODELS_DIR,
]:
    directory.mkdir(parents=True, exist_ok=True)

# Database configuration
DB_PATH = Path(
    os.getenv(
        "VOCALCLONE_DB_PATH",
        str(BASE_DIR / "vocalclone.db")
    )
)

DB_PATH.parent.mkdir(parents=True, exist_ok=True)


# JWT secret configuration
def _load_or_create_secret_key() -> str:
    env_key = os.getenv("VOCALCLONE_SECRET_KEY")

    if env_key:
        return env_key

    secret_file = BASE_DIR / ".jwt_secret"

    if secret_file.exists():
        stored = secret_file.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored

    generated = secrets.token_urlsafe(48)

    try:
        secret_file.write_text(generated, encoding="utf-8")
    except OSError:
        pass

    return generated


SECRET_KEY = _load_or_create_secret_key()
ALGORITHM = "HS256"

ACCESS_TOKEN_EXPIRE_MINUTES = int(
    os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
)

REFRESH_TOKEN_EXPIRE_DAYS = int(
    os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7")
)

MAX_FAILED_LOGIN_ATTEMPTS = int(
    os.getenv("MAX_FAILED_LOGIN_ATTEMPTS", "5")
)

LOCKOUT_DURATION_MINUTES = int(
    os.getenv("LOCKOUT_DURATION_MINUTES", "15")
)

PASSWORD_RESET_EXPIRE_MINUTES = int(
    os.getenv("PASSWORD_RESET_EXPIRE_MINUTES", "15")
)

PASSWORD_RESET_MAX_ATTEMPTS = int(
    os.getenv("PASSWORD_RESET_MAX_ATTEMPTS", "5")
)


# Optional SMTP configuration
SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "").strip()

SMTP_FROM = os.getenv(
    "SMTP_FROM",
    SMTP_USER or "noreply@vocalclone.ai"
).strip()

SMTP_USE_TLS = os.getenv(
    "SMTP_USE_TLS", "true"
).lower() in ("1", "true", "yes")


# Audio processing settings
TARGET_SAMPLE_RATE = 24000

ALLOWED_EXTENSIONS = {
    ".wav",
    ".mp3",
    ".m4a",
    ".ogg",
    ".webm",
    ".flac",
}

MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024
