from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import hashlib
import hmac
import re
import secrets
import smtplib
import threading
import time
from typing import Optional, Tuple
import uuid

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from passlib.context import CryptContext

from app.config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    ALGORITHM,
    PASSWORD_RESET_EXPIRE_MINUTES,
    REFRESH_TOKEN_EXPIRE_DAYS,
    SECRET_KEY,
    SMTP_FROM,
    SMTP_HOST,
    SMTP_PASSWORD,
    SMTP_PORT,
    SMTP_USE_TLS,
    SMTP_USER,
)
from app.database import get_db

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer(auto_error=False)

# Precomputed dummy hash to equalize login timing when an email is not registered
DUMMY_PASSWORD_HASH = pwd_context.hash("DummyTimingEqualizer#2026")

EMAIL_PATTERN = re.compile(
    r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$"
)
COMMON_WEAK_PASSWORDS = {
    "password",
    "password1",
    "password123",
    "12345678",
    "123456789",
    "1234567890",
    "qwerty123",
    "admin123",
    "welcome123",
    "letmein123",
    "changeme123",
}


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter for auth endpoints."""

    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= max_requests:
                retry_after = max(1, int(window_seconds - (now - bucket[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Too many requests. Please try again in {retry_after} seconds.",
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def validate_display_name(name: str) -> str:
    """Normalize and validate display names against control chars and length bounds."""
    cleaned = re.sub(r"\s+", " ", (name or "").strip())
    if len(cleaned) < 2 or len(cleaned) > 100:
        raise HTTPException(status_code=400, detail="Name must be between 2 and 100 characters")
    if re.search(r"[\x00-\x1f\x7f<>]", cleaned):
        raise HTTPException(status_code=400, detail="Name contains invalid characters")
    return cleaned


def validate_email(email: str) -> str:
    """Normalize and strictly validate email format."""
    cleaned = (email or "").strip().lower()
    if not cleaned or len(cleaned) > 150 or ".." in cleaned:
        raise HTTPException(status_code=400, detail="Invalid email address format")
    if not EMAIL_PATTERN.match(cleaned):
        raise HTTPException(status_code=400, detail="Invalid email address format")

    local, domain = cleaned.split("@", 1)
    if len(local) > 64 or local.startswith(".") or local.endswith("."):
        raise HTTPException(status_code=400, detail="Invalid email address format")

    labels = domain.split(".")
    if len(labels) < 2 or len(labels[-1]) < 2 or not labels[-1].isalpha():
        raise HTTPException(status_code=400, detail="Invalid email domain")
    for label in labels:
        if not label or label.startswith("-") or label.endswith("-"):
            raise HTTPException(status_code=400, detail="Invalid email domain")

    return cleaned


def validate_password_strength(
    password: str,
    email: Optional[str] = None,
    name: Optional[str] = None,
) -> None:
    """Enforce strong password rules compatible with bcrypt's 72-byte limit."""
    if not password or len(password) < 8:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 8 characters long",
        )
    if len(password.encode("utf-8")) > 72:
        raise HTTPException(
            status_code=400,
            detail="Password must not exceed 72 bytes",
        )
    if not re.search(r"[A-Z]", password):
        raise HTTPException(
            status_code=400,
            detail="Password must include at least one uppercase letter",
        )
    if not re.search(r"[a-z]", password):
        raise HTTPException(
            status_code=400,
            detail="Password must include at least one lowercase letter",
        )
    if not re.search(r"\d", password):
        raise HTTPException(
            status_code=400,
            detail="Password must include at least one number",
        )

    lowered = password.lower()
    if lowered in COMMON_WEAK_PASSWORDS:
        raise HTTPException(
            status_code=400,
            detail="Password is too common. Please choose a more unique password",
        )
    if email and "@" in email:
        local_part = email.split("@", 1)[0].strip().lower()
        if len(local_part) >= 4 and local_part in lowered:
            raise HTTPException(
                status_code=400,
                detail="Password must not contain your email username",
            )
    if name:
        for part in name.strip().lower().split():
            if len(part) >= 4 and part in lowered:
                raise HTTPException(
                    status_code=400,
                    detail="Password must not contain your name",
                )


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not plain_password or not hashed_password:
        return False
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except Exception:
        return False


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def hash_token(token: str) -> str:
    """Create a deterministic SHA-256 hash for storing high-entropy tokens in SQLite."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_secret(value: str) -> str:
    """Create a keyed HMAC-SHA256 digest for short OTPs and reset tokens."""
    return hmac.new(
        SECRET_KEY.encode("utf-8"),
        value.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def generate_reset_code() -> str:
    """Generate a cryptographically random 6-digit numeric verification code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_reset_token() -> str:
    """Generate a cryptographically random URL-safe reset token."""
    return secrets.token_urlsafe(32)


def _deliver_security_code_email(
    to_email: str, user_name: str, code: str, subject: str, intro: str, dev_label: str
) -> str:
    body = (
        f"Hello {user_name or 'Researcher'},\n\n"
        f"{intro}\n\n"
        f"Your 6-digit verification code is: {code}\n"
        f"This code expires in {PASSWORD_RESET_EXPIRE_MINUTES} minutes.\n\n"
        f"If you did not request this, you can safely ignore this message.\n\n"
        f"- VocalClone AI Security Team"
    )

    if SMTP_HOST:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = SMTP_FROM
        msg["To"] = to_email
        msg.set_content(body)

        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            if SMTP_USE_TLS:
                server.starttls()
            if SMTP_USER and SMTP_PASSWORD:
                server.login(SMTP_USER, SMTP_PASSWORD)
            server.send_message(msg)
        return "smtp"

    print("\n" + "=" * 65)
    print(f" [DEV EMAIL PREVIEW] {dev_label}")
    print(f" To      : {to_email}")
    print(f" Code    : {code}")
    print(f" Expires : {PASSWORD_RESET_EXPIRE_MINUTES} minutes")
    print("=" * 65 + "\n", flush=True)
    return "console"


def send_password_reset_email(to_email: str, user_name: str, code: str) -> str:
    """
    Send password reset verification code via SMTP when configured.
    Falls back to console notification in local dev environments without SMTP.
    """
    return _deliver_security_code_email(
        to_email=to_email,
        user_name=user_name,
        code=code,
        subject="VocalClone AI - Password Reset Verification Code",
        intro="We received a request to reset your VocalClone AI account password.",
        dev_label="PASSWORD RESET VERIFICATION CODE",
    )


def parse_utc_timestamp(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def to_utc_iso(value: Optional[str]) -> Optional[str]:
    """Normalize SQLite timestamps to UTC ISO-8601 strings ending in 'Z'."""
    if not value:
        return None
    dt = parse_utc_timestamp(value)
    if not dt:
        return str(value)
    return dt.isoformat().replace("+00:00", "Z")


def create_access_token(
    data: dict,
    session_id: Optional[str] = None,
    token_version: int = 0,
    expires_delta: Optional[timedelta] = None,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode = data.copy()
    to_encode.update({
        "exp": expire,
        "iat": now,
        "type": "access",
        "jti": session_id or str(uuid.uuid4()),
        "tv": token_version,
    })
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def create_refresh_token(
    user_id: str,
    session_id: str,
    token_version: int = 0,
    expires_delta: Optional[timedelta] = None,
) -> Tuple[str, datetime]:
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS))
    payload = {
        "sub": user_id,
        "jti": session_id,
        "type": "refresh",
        "tv": token_version,
        "nonce": secrets.token_hex(8),
        "iat": now,
        "exp": expire,
    }
    token = jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)
    return token, expire


def decode_token(token: str, expected_type: str = "access") -> dict:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_type = payload.get("type")
    if token_type != expected_type or not payload.get("sub") or not payload.get("jti"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> dict:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_token(credentials.credentials, expected_type="access")
    user_id: str = payload["sub"]
    jti: str = payload["jti"]
    token_tv: int = int(payload.get("tv", 0))

    expired_session = False
    with get_db() as conn:
        user = conn.execute(
            """
            SELECT id, name, email, role, is_active, organization, token_version,
                   last_login, created_at, updated_at
            FROM users
            WHERE id = ?
            """,
            (user_id,),
        ).fetchone()

        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found",
                headers={"WWW-Authenticate": "Bearer"},
            )

        user_dict = dict(user)
        if not user_dict.get("is_active", 1):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated. Please contact an administrator.",
            )

        current_tv = int(user_dict.get("token_version") or 0)
        if token_tv != current_tv:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session is no longer valid after security update. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        session_row = conn.execute(
            "SELECT is_revoked, expires_at, last_used_at FROM user_sessions WHERE id = ? AND user_id = ?",
            (jti, user_id),
        ).fetchone()
        if not session_row:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session not found. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if session_row["is_revoked"]:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been revoked. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        now_utc = datetime.now(timezone.utc)
        exp_dt = parse_utc_timestamp(session_row["expires_at"])
        if exp_dt and exp_dt < now_utc:
            conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE id = ?", (jti,))
            expired_session = True
        else:
            last_used_dt = parse_utc_timestamp(session_row["last_used_at"])
            if not last_used_dt or (now_utc - last_used_dt).total_seconds() >= 60:
                conn.execute(
                    "UPDATE user_sessions SET last_used_at = ? WHERE id = ?",
                    (now_utc.isoformat(), jti),
                )

    if expired_session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_dict["is_active"] = bool(user_dict["is_active"])
    user_dict["current_session_id"] = jti
    return user_dict


def require_admin(current_user: dict = Depends(get_current_user)) -> dict:
    if current_user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required",
        )
    return current_user


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Optional[dict]:
    if not credentials:
        return None
    return get_current_user(credentials)
