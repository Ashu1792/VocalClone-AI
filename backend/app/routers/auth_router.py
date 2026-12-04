from datetime import datetime, timedelta, timezone
import hmac
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from app.auth import (
    DUMMY_PASSWORD_HASH,
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_reset_code,
    generate_reset_token,
    get_current_user,
    get_password_hash,
    hash_secret,
    hash_token,
    parse_utc_timestamp,
    rate_limiter,
    security,
    send_password_reset_email,
    to_utc_iso,
    validate_display_name,
    validate_email,
    validate_password_strength,
    verify_password,
)
from app.config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    LOCKOUT_DURATION_MINUTES,
    MAX_FAILED_LOGIN_ATTEMPTS,
    PASSWORD_RESET_EXPIRE_MINUTES,
    PASSWORD_RESET_MAX_ATTEMPTS,
    SMTP_HOST,
)
from app.database import (
    cascade_delete_user_data,
    get_db,
    init_db,
    log_event,
    unlink_files_safely,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=3, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)
    organization: Optional[str] = Field(default="GLA University", max_length=120)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)


class RefreshTokenRequest(BaseModel):
    refreshToken: str = Field(..., min_length=10)


class UpdateProfileRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    organization: Optional[str] = Field(default=None, max_length=120)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=1, max_length=128)
    revoke_other_sessions: bool = True


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=150)


class VerifyResetCodeRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=150)
    code: str = Field(..., min_length=1, max_length=12)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=150)
    new_password: str = Field(..., min_length=1, max_length=128)
    resetToken: Optional[str] = Field(default=None, min_length=10, max_length=200)
    code: Optional[str] = Field(default=None, min_length=1, max_length=12)


class DeleteAccountRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)


class UserPreferencesRequest(BaseModel):
    theme: Optional[Literal["light", "dark", "system"]] = None
    default_stability: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    default_similarity_boost: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    default_speed: Optional[float] = Field(default=None, ge=0.7, le=1.4)
    default_pitch_shift: Optional[float] = Field(default=None, ge=-6.0, le=6.0)
    default_clarity_enhance: Optional[bool] = None
    active_voice_id: Optional[str] = Field(default=None, max_length=100)


def _format_user_row(row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"] if "role" in keys and row["role"] else "user",
        "is_active": bool(row["is_active"]) if "is_active" in keys else True,
        "organization": row["organization"] if "organization" in keys and row["organization"] else "GLA University",
        "last_login": to_utc_iso(row["last_login"]) if "last_login" in keys else None,
        "created_at": to_utc_iso(row["created_at"]) if "created_at" in keys else None,
        "updated_at": to_utc_iso(row["updated_at"]) if "updated_at" in keys else None,
    }


def _format_preferences_row(row) -> dict:
    if not row:
        return {
            "theme": "light",
            "default_stability": 0.65,
            "default_similarity_boost": 0.75,
            "default_speed": 1.0,
            "default_pitch_shift": 0.0,
            "default_clarity_enhance": True,
            "active_voice_id": None,
        }
    return {
        "theme": row["theme"] if row["theme"] in ("light", "dark", "system") else "light",
        "default_stability": float(row["default_stability"]),
        "default_similarity_boost": float(row["default_similarity_boost"]),
        "default_speed": float(row["default_speed"]),
        "default_pitch_shift": float(row["default_pitch_shift"]),
        "default_clarity_enhance": bool(row["default_clarity_enhance"]),
        "active_voice_id": row["active_voice_id"],
    }


def _extract_device_info(request: Request) -> tuple[str, str]:
    ua = request.headers.get("user-agent", "Web Browser")
    if len(ua) > 120:
        ua = ua[:117] + "..."
    ip = request.client.host if request.client else "unknown"
    return ua, ip


def _purge_expired_sessions(conn, user_id: str) -> None:
    """Mark expired user_sessions as revoked so active session lists stay accurate."""
    rows = conn.execute(
        "SELECT id, expires_at FROM user_sessions WHERE user_id = ? AND is_revoked = 0",
        (user_id,),
    ).fetchall()
    now = datetime.now(timezone.utc)
    expired_ids = []
    for r in rows:
        exp_dt = parse_utc_timestamp(r["expires_at"])
        if exp_dt and exp_dt < now:
            expired_ids.append(r["id"])
    if expired_ids:
        placeholders = ",".join("?" for _ in expired_ids)
        conn.execute(
            f"UPDATE user_sessions SET is_revoked = 1 WHERE id IN ({placeholders})",
            expired_ids,
        )


def ensure_demo_users() -> None:
    """Ensure standard demo, admin, and student accounts exist for instant evaluation."""
    try:
        init_db()
        with get_db() as conn:
            demo_accounts = [
                ("Ashu Pal", "ashupal@gla.ac.in", "Password@123", "admin", "GLA University - Team VOCAL TECH"),
                ("Demo Evaluator", "demo@vocalclone.ai", "Demo@123", "admin", "GLA University - Evaluation Panel"),
                ("GLA Student", "student@gla.ac.in", "Password@123", "user", "GLA University - B.Tech AIML"),
            ]
            for name, email, pw, role, org in demo_accounts:
                existing = conn.execute(
                    "SELECT id, role FROM users WHERE email = ?", (email,)
                ).fetchone()
                if not existing:
                    u_id = str(uuid.uuid4())
                    pw_hash = get_password_hash(pw)
                    conn.execute(
                        """
                        INSERT INTO users (id, name, email, password_hash, role, is_active, organization)
                        VALUES (?, ?, ?, ?, ?, 1, ?)
                        """,
                        (u_id, name, email, pw_hash, role, org),
                    )
                    conn.execute(
                        "INSERT OR IGNORE INTO user_preferences (user_id, theme) VALUES (?, 'light')",
                        (u_id,),
                    )
                elif role == "admin" and existing["role"] != "admin":
                    conn.execute(
                        "UPDATE users SET role = 'admin', organization = COALESCE(organization, ?) WHERE id = ?",
                        (org, existing["id"]),
                    )
    except Exception as exc:
        print(f"Demo user init warning: {exc}")


# Run demo user seeding on router load
ensure_demo_users()


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(data: RegisterRequest, request: Request):
    _, ip = _extract_device_info(request)
    rate_limiter.check(f"register:{ip}", max_requests=15, window_seconds=300)

    name = validate_display_name(data.name)
    email = validate_email(data.email)
    validate_password_strength(data.password, email=email, name=name)
    organization = (data.organization or "GLA University").strip() or "GLA University"

    user_id = str(uuid.uuid4())
    pw_hash = get_password_hash(data.password)

    with get_db() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="Email is already registered. Please sign in.")

        conn.execute(
            """
            INSERT INTO users (id, name, email, password_hash, role, is_active, organization)
            VALUES (?, ?, ?, ?, 'user', 1, ?)
            """,
            (user_id, name, email, pw_hash, organization),
        )
        conn.execute(
            """
            INSERT INTO user_preferences (user_id, theme) VALUES (?, 'light')
            """,
            (user_id,),
        )

    log_event("USER_REGISTER", {"user_id": user_id, "email": email}, user_id=user_id)
    return {
        "id": user_id,
        "name": name,
        "email": email,
        "role": "user",
        "organization": organization,
        "message": "User registered successfully",
    }


@router.post("/login")
def login(data: LoginRequest, request: Request):
    device_info, ip_address = _extract_device_info(request)
    rate_limiter.check(f"login:{ip_address}", max_requests=30, window_seconds=60)

    email = validate_email(data.email)
    password = data.password
    if not password or not password.strip():
        raise HTTPException(status_code=400, detail="Email and password are required")

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    pending_error: Optional[HTTPException] = None
    pending_log: Optional[tuple[str, dict, Optional[str]]] = None

    with get_db() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()

        if not user:
            # Equalize response timing with a dummy bcrypt check
            verify_password(password, DUMMY_PASSWORD_HASH)
            pending_log = ("USER_LOGIN_FAILED", {"email": email, "ip": ip_address}, None)
            pending_error = HTTPException(status_code=401, detail="Invalid email or password")
        else:
            locked_until = parse_utc_timestamp(user["locked_until"]) if "locked_until" in user.keys() else None
            if locked_until and locked_until > now:
                mins_left = max(1, int((locked_until - now).total_seconds() // 60) + 1)
                pending_log = ("USER_LOGIN_LOCKED", {"user_id": user["id"], "email": email}, user["id"])
                pending_error = HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Account temporarily locked due to repeated failed attempts. Try again in {mins_left} minute(s) or reset your password.",
                )
            elif not verify_password(password, user["password_hash"]):
                attempts = int(user["failed_login_attempts"] or 0) + 1 if "failed_login_attempts" in user.keys() else 1
                if attempts >= MAX_FAILED_LOGIN_ATTEMPTS:
                    lock_dt = (now + timedelta(minutes=LOCKOUT_DURATION_MINUTES)).isoformat()
                    conn.execute(
                        "UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?",
                        (attempts, lock_dt, user["id"]),
                    )
                    pending_log = (
                        "USER_ACCOUNT_LOCKED",
                        {"user_id": user["id"], "email": email, "attempts": attempts},
                        user["id"],
                    )
                    pending_error = HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail=f"Too many failed login attempts. Account locked for {LOCKOUT_DURATION_MINUTES} minutes. Use Forgot Password to recover access.",
                    )
                else:
                    conn.execute(
                        "UPDATE users SET failed_login_attempts = ? WHERE id = ?",
                        (attempts, user["id"]),
                    )
                    pending_log = (
                        "USER_LOGIN_FAILED",
                        {"email": email, "attempts": attempts, "ip": ip_address},
                        user["id"],
                    )
                    pending_error = HTTPException(status_code=401, detail="Invalid email or password")
            elif not user["is_active"]:
                pending_log = ("USER_LOGIN_BLOCKED", {"user_id": user["id"], "email": email}, user["id"])
                pending_error = HTTPException(
                    status_code=403,
                    detail="Your account has been deactivated. Please contact an administrator.",
                )
            else:
                session_id = str(uuid.uuid4())
                token_version = int(user["token_version"] or 0) if "token_version" in user.keys() else 0
                refresh_token, refresh_exp = create_refresh_token(
                    user["id"], session_id, token_version=token_version
                )
                access_token = create_access_token(
                    data={
                        "sub": user["id"],
                        "name": user["name"],
                        "email": user["email"],
                        "role": user["role"] or "user",
                    },
                    session_id=session_id,
                    token_version=token_version,
                )

                conn.execute(
                    """
                    UPDATE users
                    SET last_login = ?, failed_login_attempts = 0, locked_until = NULL
                    WHERE id = ?
                    """,
                    (now_iso, user["id"]),
                )
                conn.execute(
                    """
                    INSERT INTO user_sessions (
                        id, user_id, refresh_token_hash, device_info, ip_address, expires_at, last_used_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        session_id,
                        user["id"],
                        hash_token(refresh_token),
                        device_info,
                        ip_address,
                        refresh_exp.isoformat(),
                        now_iso,
                    ),
                )
                updated_user = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                formatted_user = _format_user_row(updated_user)

    if pending_log:
        log_event(pending_log[0], pending_log[1], user_id=pending_log[2])
    if pending_error:
        raise pending_error

    log_event(
        "USER_LOGIN",
        {"user_id": formatted_user["id"], "email": email, "session_id": session_id},
        user_id=formatted_user["id"],
    )

    return {
        "token": access_token,
        "refreshToken": refresh_token,
        "tokenType": "bearer",
        "expiresIn": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": formatted_user,
    }


@router.post("/refresh")
def refresh_session(data: RefreshTokenRequest):
    payload = decode_token(data.refreshToken, expected_type="refresh")
    user_id = payload["sub"]
    session_id = payload["jti"]
    token_tv = int(payload.get("tv", 0))
    token_hash = hash_token(data.refreshToken)
    now = datetime.now(timezone.utc)
    pending_error: Optional[HTTPException] = None
    reuse_detected = False

    with get_db() as conn:
        session = conn.execute(
            "SELECT * FROM user_sessions WHERE id = ? AND user_id = ?",
            (session_id, user_id),
        ).fetchone()
        if not session or session["is_revoked"]:
            pending_error = HTTPException(status_code=401, detail="Refresh token is invalid or revoked")
        elif not hmac.compare_digest(session["refresh_token_hash"], token_hash):
            prev_hash = session["previous_refresh_token_hash"] if "previous_refresh_token_hash" in session.keys() else None
            if prev_hash and hmac.compare_digest(prev_hash, token_hash):
                # Refresh token reuse detected -> revoke session immediately
                conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE id = ?", (session_id,))
                reuse_detected = True
                pending_error = HTTPException(
                    status_code=401,
                    detail="Security alert: refresh token reuse detected. Session revoked, please sign in again.",
                )
            else:
                pending_error = HTTPException(status_code=401, detail="Refresh token is invalid or revoked")
        else:
            exp_dt = parse_utc_timestamp(session["expires_at"])
            if not exp_dt or exp_dt < now:
                conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE id = ?", (session_id,))
                pending_error = HTTPException(status_code=401, detail="Refresh token has expired. Please sign in again.")
            else:
                user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
                if not user or not user["is_active"]:
                    pending_error = HTTPException(status_code=403, detail="Account is inactive or unavailable")
                else:
                    current_tv = int(user["token_version"] or 0) if "token_version" in user.keys() else 0
                    if token_tv != current_tv:
                        conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE id = ?", (session_id,))
                        pending_error = HTTPException(status_code=401, detail="Session invalidated after password change. Please sign in again.")
                    else:
                        new_refresh_token, new_refresh_exp = create_refresh_token(
                            user_id, session_id, token_version=current_tv
                        )
                        new_access_token = create_access_token(
                            data={
                                "sub": user["id"],
                                "name": user["name"],
                                "email": user["email"],
                                "role": user["role"] or "user",
                            },
                            session_id=session_id,
                            token_version=current_tv,
                        )

                        conn.execute(
                            """
                            UPDATE user_sessions
                            SET previous_refresh_token_hash = refresh_token_hash,
                                refresh_token_hash = ?,
                                expires_at = ?,
                                last_used_at = ?
                            WHERE id = ?
                            """,
                            (hash_token(new_refresh_token), new_refresh_exp.isoformat(), now.isoformat(), session_id),
                        )
                        formatted_user = _format_user_row(user)

    if reuse_detected:
        log_event("SECURITY_REFRESH_TOKEN_REUSE", {"session_id": session_id}, user_id=user_id)
    if pending_error:
        raise pending_error

    return {
        "token": new_access_token,
        "refreshToken": new_refresh_token,
        "tokenType": "bearer",
        "expiresIn": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": formatted_user,
    }


@router.post("/forgot-password")
def forgot_password(data: ForgotPasswordRequest, request: Request):
    _, ip_address = _extract_device_info(request)
    email = validate_email(data.email)

    rate_limiter.check(f"forgot_ip:{ip_address}", max_requests=15, window_seconds=300)
    rate_limiter.check(f"forgot_email:{email}", max_requests=5, window_seconds=300)

    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(minutes=PASSWORD_RESET_EXPIRE_MINUTES)).isoformat()
    delivery_mode = "smtp" if SMTP_HOST else "dev-console"
    pending_error: Optional[HTTPException] = None
    pending_log: Optional[tuple[str, dict, Optional[str]]] = None

    with get_db() as conn:
        user = conn.execute(
            "SELECT id, name, email, is_active FROM users WHERE email = ?",
            (email,),
        ).fetchone()

        if user and user["is_active"]:
            conn.execute(
                "UPDATE password_reset_tokens SET is_used = 1 WHERE user_id = ? AND is_used = 0",
                (user["id"],),
            )
            code = generate_reset_code()
            reset_id = str(uuid.uuid4())
            conn.execute(
                """
                INSERT INTO password_reset_tokens (
                    id, user_id, email, code_hash, expires_at
                ) VALUES (?, ?, ?, ?, ?)
                """,
                (reset_id, user["id"], email, hash_secret(code), expires_at),
            )
            try:
                delivery_mode = send_password_reset_email(email, user["name"], code)
                pending_log = (
                    "USER_PASSWORD_RESET_REQUESTED",
                    {"email": email, "delivery": delivery_mode},
                    user["id"],
                )
            except Exception as exc:
                conn.execute("DELETE FROM password_reset_tokens WHERE id = ?", (reset_id,))
                pending_log = (
                    "USER_PASSWORD_RESET_DELIVERY_FAILED",
                    {"email": email, "error": str(exc)},
                    user["id"],
                )
                pending_error = HTTPException(
                    status_code=503,
                    detail="Unable to send password reset email right now. Please check SMTP configuration or try again later.",
                )

    if pending_log:
        log_event(pending_log[0], pending_log[1], user_id=pending_log[2])
    if pending_error:
        raise pending_error

    return {
        "message": "If an active account exists for that email, a 6-digit verification code has been sent.",
        "expiresInMinutes": PASSWORD_RESET_EXPIRE_MINUTES,
        "deliveryMode": delivery_mode,
    }


@router.post("/verify-reset-code")
def verify_reset_code(data: VerifyResetCodeRequest, request: Request):
    _, ip_address = _extract_device_info(request)
    rate_limiter.check(f"verify_reset:{ip_address}", max_requests=20, window_seconds=300)

    email = validate_email(data.email)
    code = data.code.strip()
    if not code.isdigit() or len(code) != 6:
        raise HTTPException(status_code=400, detail="Verification code must be a 6-digit number")

    now = datetime.now(timezone.utc)
    pending_error: Optional[HTTPException] = None
    reset_token: Optional[str] = None

    with get_db() as conn:
        row = conn.execute(
            """
            SELECT * FROM password_reset_tokens
            WHERE email = ? AND is_used = 0
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (email,),
        ).fetchone()

        if not row:
            pending_error = HTTPException(status_code=400, detail="Invalid or expired verification code")
        else:
            exp_dt = parse_utc_timestamp(row["expires_at"])
            attempts = int(row["attempts"] or 0)
            if not exp_dt or exp_dt < now:
                conn.execute("UPDATE password_reset_tokens SET is_used = 1 WHERE id = ?", (row["id"],))
                pending_error = HTTPException(status_code=400, detail="Verification code has expired. Please request a new one.")
            elif attempts >= PASSWORD_RESET_MAX_ATTEMPTS:
                conn.execute("UPDATE password_reset_tokens SET is_used = 1 WHERE id = ?", (row["id"],))
                pending_error = HTTPException(
                    status_code=400,
                    detail="Maximum verification attempts exceeded. Please request a new code.",
                )
            elif not hmac.compare_digest(row["code_hash"], hash_secret(code)):
                attempts += 1
                mark_used = 1 if attempts >= PASSWORD_RESET_MAX_ATTEMPTS else 0
                conn.execute(
                    "UPDATE password_reset_tokens SET attempts = ?, is_used = ? WHERE id = ?",
                    (attempts, mark_used, row["id"]),
                )
                remaining = max(0, PASSWORD_RESET_MAX_ATTEMPTS - attempts)
                if remaining == 0:
                    pending_error = HTTPException(
                        status_code=400,
                        detail="Too many invalid attempts. Please request a new verification code.",
                    )
                else:
                    pending_error = HTTPException(
                        status_code=400,
                        detail=f"Invalid verification code ({remaining} attempt(s) remaining)",
                    )
            else:
                reset_token = generate_reset_token()
                conn.execute(
                    "UPDATE password_reset_tokens SET reset_token_hash = ? WHERE id = ?",
                    (hash_secret(reset_token), row["id"]),
                )

    if pending_error:
        raise pending_error

    return {
        "verified": True,
        "resetToken": reset_token,
        "message": "Verification code confirmed. You can now set a new password.",
    }


@router.post("/reset-password")
def reset_password_with_code(data: ResetPasswordRequest, request: Request):
    _, ip_address = _extract_device_info(request)
    rate_limiter.check(f"reset_pw:{ip_address}", max_requests=15, window_seconds=300)

    email = validate_email(data.email)
    if not data.resetToken and not data.code:
        raise HTTPException(status_code=400, detail="Verification code or reset token is required")

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    pending_error: Optional[HTTPException] = None
    user_id: Optional[str] = None

    with get_db() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not user or not user["is_active"]:
            pending_error = HTTPException(status_code=400, detail="Invalid or expired password reset request")
        else:
            row = conn.execute(
                """
                SELECT * FROM password_reset_tokens
                WHERE user_id = ? AND is_used = 0
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (user["id"],),
            ).fetchone()

            if not row:
                pending_error = HTTPException(status_code=400, detail="Invalid or expired password reset request")
            else:
                exp_dt = parse_utc_timestamp(row["expires_at"])
                if not exp_dt or exp_dt < now:
                    conn.execute("UPDATE password_reset_tokens SET is_used = 1 WHERE id = ?", (row["id"],))
                    pending_error = HTTPException(status_code=400, detail="Reset code has expired. Please request a new one.")
                else:
                    verified = False
                    if data.resetToken:
                        if row["reset_token_hash"] and hmac.compare_digest(
                            row["reset_token_hash"], hash_secret(data.resetToken.strip())
                        ):
                            verified = True
                    elif data.code:
                        code = data.code.strip()
                        attempts = int(row["attempts"] or 0)
                        if attempts >= PASSWORD_RESET_MAX_ATTEMPTS:
                            conn.execute("UPDATE password_reset_tokens SET is_used = 1 WHERE id = ?", (row["id"],))
                            pending_error = HTTPException(status_code=400, detail="Too many invalid attempts. Please request a new code.")
                        elif code.isdigit() and len(code) == 6 and hmac.compare_digest(row["code_hash"], hash_secret(code)):
                            verified = True
                        else:
                            attempts += 1
                            mark_used = 1 if attempts >= PASSWORD_RESET_MAX_ATTEMPTS else 0
                            conn.execute(
                                "UPDATE password_reset_tokens SET attempts = ?, is_used = ? WHERE id = ?",
                                (attempts, mark_used, row["id"]),
                            )

                    if not pending_error and not verified:
                        pending_error = HTTPException(status_code=400, detail="Invalid verification code or reset token")

                    if not pending_error:
                        validate_password_strength(data.new_password, email=user["email"], name=user["name"])
                        if verify_password(data.new_password, user["password_hash"]):
                            pending_error = HTTPException(
                                status_code=400,
                                detail="New password must differ from your current password",
                            )
                        else:
                            new_hash = get_password_hash(data.new_password)
                            conn.execute(
                                """
                                UPDATE users
                                SET password_hash = ?,
                                    failed_login_attempts = 0,
                                    locked_until = NULL,
                                    token_version = COALESCE(token_version, 0) + 1,
                                    updated_at = ?
                                WHERE id = ?
                                """,
                                (new_hash, now_iso, user["id"]),
                            )
                            conn.execute(
                                "UPDATE user_sessions SET is_revoked = 1 WHERE user_id = ?",
                                (user["id"],),
                            )
                            conn.execute(
                                "UPDATE password_reset_tokens SET is_used = 1, used_at = ? WHERE user_id = ? AND is_used = 0",
                                (now_iso, user["id"]),
                            )
                            user_id = user["id"]

    if pending_error:
        raise pending_error

    log_event("USER_PASSWORD_RESET_COMPLETED", {"email": email}, user_id=user_id)
    return {"message": "Password reset successfully. Please sign in with your new password."}


@router.post("/logout")
def logout(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)):
    """Revoke the current session token in the database."""
    if not credentials:
        return {"message": "Signed out"}

    try:
        payload = decode_token(credentials.credentials, expected_type="access")
        jti = payload.get("jti")
        user_id = payload.get("sub")
        if jti and user_id:
            with get_db() as conn:
                conn.execute(
                    "UPDATE user_sessions SET is_revoked = 1 WHERE id = ? AND user_id = ?",
                    (jti, user_id),
                )
            log_event("USER_LOGOUT", {"session_id": jti}, user_id=user_id)
    except HTTPException:
        pass

    return {"message": "Signed out successfully"}


@router.get("/sessions")
def list_my_sessions(current_user: dict = Depends(get_current_user)):
    """List active, non-expired authenticated sessions for the current user."""
    current_jti = current_user.get("current_session_id")
    with get_db() as conn:
        _purge_expired_sessions(conn, current_user["id"])
        rows = conn.execute(
            """
            SELECT id, device_info, ip_address, expires_at, created_at, last_used_at
            FROM user_sessions
            WHERE user_id = ? AND is_revoked = 0
            ORDER BY last_used_at DESC
            """,
            (current_user["id"],),
        ).fetchall()

    return [
        {
            "id": r["id"],
            "deviceInfo": r["device_info"],
            "ipAddress": r["ip_address"],
            "expiresAt": to_utc_iso(r["expires_at"]),
            "createdAt": to_utc_iso(r["created_at"]),
            "lastUsedAt": to_utc_iso(r["last_used_at"]),
            "isCurrent": r["id"] == current_jti,
        }
        for r in rows
    ]


@router.post("/sessions/revoke-others")
def revoke_other_sessions(current_user: dict = Depends(get_current_user)):
    """Revoke all other active sessions for the current user except the current one."""
    current_jti = current_user.get("current_session_id")
    with get_db() as conn:
        conn.execute(
            "UPDATE user_sessions SET is_revoked = 1 WHERE user_id = ? AND id != ?",
            (current_user["id"], current_jti),
        )
    log_event("USER_OTHER_SESSIONS_REVOKED", {"kept_session": current_jti}, user_id=current_user["id"])
    return {"message": "All other sessions revoked successfully"}


@router.delete("/sessions/{session_id}")
def revoke_my_session(session_id: str, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        row = conn.execute(
            "SELECT id FROM user_sessions WHERE id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Session not found")
        conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE id = ?", (session_id,))

    log_event("USER_SESSION_REVOKED", {"session_id": session_id}, user_id=current_user["id"])
    return {"message": "Session revoked successfully"}


@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    """Fetch authenticated user profile along with personalized usage stats."""
    user_id = current_user["id"]
    with get_db() as conn:
        _purge_expired_sessions(conn, user_id)
        profiles_count = conn.execute(
            "SELECT COUNT(*) FROM voice_profiles WHERE user_id = ?",
            (user_id,),
        ).fetchone()[0]

        samples_count = conn.execute(
            "SELECT COUNT(*) FROM voice_samples WHERE user_id = ?",
            (user_id,),
        ).fetchone()[0]

        processed_count = conn.execute(
            "SELECT COUNT(*) FROM processed_audio WHERE user_id = ?",
            (user_id,),
        ).fetchone()[0]

        training_runs_count = conn.execute(
            "SELECT COUNT(*) FROM voice_training_runs WHERE user_id = ?",
            (user_id,),
        ).fetchone()[0]

        generations_row = conn.execute(
            """
            SELECT COUNT(*), AVG(similarity_score), AVG(generation_time_sec)
            FROM speech_requests WHERE user_id = ?
            """,
            (user_id,),
        ).fetchone()
        generations_count = generations_row[0] or 0
        avg_sim_pct = round((generations_row[1] or 0.0) * 100, 1) if generations_count else 0.0
        avg_lat_sec = round(generations_row[2] or 0.0, 2) if generations_count else 0.0

        active_sessions_count = conn.execute(
            "SELECT COUNT(*) FROM user_sessions WHERE user_id = ? AND is_revoked = 0",
            (user_id,),
        ).fetchone()[0]

        last_gen = conn.execute(
            "SELECT created_at FROM speech_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
            (user_id,),
        ).fetchone()

        pref_row = conn.execute(
            "SELECT * FROM user_preferences WHERE user_id = ?",
            (user_id,),
        ).fetchone()

    role_label = (
        "Administrator / Project Lead"
        if current_user.get("role") == "admin"
        else "Verified AIML Student / Researcher"
    )

    return {
        "user": {
            "id": current_user["id"],
            "name": current_user["name"],
            "email": current_user["email"],
            "role": current_user.get("role", "user"),
            "is_active": current_user.get("is_active", True),
            "organization": current_user.get("organization") or "GLA University",
            "last_login": to_utc_iso(current_user.get("last_login")),
            "created_at": to_utc_iso(current_user.get("created_at")),
            "currentSessionId": current_user.get("current_session_id"),
        },
        "stats": {
            "profilesCount": profiles_count,
            "samplesCount": samples_count,
            "processedCount": processed_count,
            "trainingRunsCount": training_runs_count,
            "generationsCount": generations_count,
            "avgSimilarityPct": avg_sim_pct,
            "avgLatencySec": avg_lat_sec,
            "activeSessionsCount": active_sessions_count,
            "lastGeneration": to_utc_iso(last_gen[0]) if last_gen else None,
            "accountStatus": role_label,
        },
        "preferences": _format_preferences_row(pref_row),
    }


@router.get("/preferences")
def get_user_preferences(current_user: dict = Depends(get_current_user)):
    """Load persisted Studio theme and synthesis preferences from SQLite."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM user_preferences WHERE user_id = ?",
            (current_user["id"],),
        ).fetchone()
    return _format_preferences_row(row)


@router.put("/preferences")
def update_user_preferences(
    data: UserPreferencesRequest,
    current_user: dict = Depends(get_current_user),
):
    """Persist Studio theme and synthesis defaults in SQLite."""
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        existing = conn.execute(
            "SELECT * FROM user_preferences WHERE user_id = ?",
            (current_user["id"],),
        ).fetchone()
        current_prefs = _format_preferences_row(existing)

        new_theme = data.theme if data.theme is not None else current_prefs["theme"]
        new_stab = data.default_stability if data.default_stability is not None else current_prefs["default_stability"]
        new_sim = data.default_similarity_boost if data.default_similarity_boost is not None else current_prefs["default_similarity_boost"]
        new_speed = data.default_speed if data.default_speed is not None else current_prefs["default_speed"]
        new_pitch = data.default_pitch_shift if data.default_pitch_shift is not None else current_prefs["default_pitch_shift"]
        new_clarity = (
            data.default_clarity_enhance
            if data.default_clarity_enhance is not None
            else current_prefs["default_clarity_enhance"]
        )
        new_voice = (
            data.active_voice_id
            if data.active_voice_id is not None
            else current_prefs["active_voice_id"]
        )

        conn.execute(
            """
            INSERT INTO user_preferences (
                user_id, theme, default_stability, default_similarity_boost,
                default_speed, default_pitch_shift, default_clarity_enhance,
                active_voice_id, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                theme = excluded.theme,
                default_stability = excluded.default_stability,
                default_similarity_boost = excluded.default_similarity_boost,
                default_speed = excluded.default_speed,
                default_pitch_shift = excluded.default_pitch_shift,
                default_clarity_enhance = excluded.default_clarity_enhance,
                active_voice_id = excluded.active_voice_id,
                updated_at = excluded.updated_at
            """,
            (
                current_user["id"],
                new_theme,
                new_stab,
                new_sim,
                new_speed,
                new_pitch,
                1 if new_clarity else 0,
                new_voice,
                now_iso,
            ),
        )
        updated = conn.execute(
            "SELECT * FROM user_preferences WHERE user_id = ?",
            (current_user["id"],),
        ).fetchone()

    return _format_preferences_row(updated)


@router.get("/security-events")
def get_my_security_events(
    limit: int = Query(default=20, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
):
    """Fetch the authenticated user's own security and activity history from SQLite."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, event_type, details, created_at
            FROM system_logs
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT ?
            """,
            (current_user["id"], limit),
        ).fetchall()

    return [
        {
            "id": r["id"],
            "event_type": r["event_type"],
            "details": r["details"],
            "created_at": to_utc_iso(r["created_at"]),
        }
        for r in rows
    ]


@router.put("/profile")
def update_profile(data: UpdateProfileRequest, current_user: dict = Depends(get_current_user)):
    """Update current user's display name and organization."""
    new_name = validate_display_name(data.name)

    org = (
        data.organization.strip()
        if data.organization is not None
        else current_user.get("organization") or "GLA University"
    )
    now_iso = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        conn.execute(
            "UPDATE users SET name = ?, organization = ?, updated_at = ? WHERE id = ?",
            (new_name, org, now_iso, current_user["id"]),
        )
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (current_user["id"],)).fetchone()

    log_event(
        "USER_PROFILE_UPDATE",
        {"user_id": current_user["id"], "new_name": new_name, "organization": org},
        user_id=current_user["id"],
    )
    return {
        "message": "Profile updated successfully",
        "name": new_name,
        "organization": org,
        "user": _format_user_row(updated),
    }


@router.post("/change-password")
def change_password(data: ChangePasswordRequest, current_user: dict = Depends(get_current_user)):
    """Change user password after verifying the current password."""
    validate_password_strength(
        data.new_password,
        email=current_user.get("email"),
        name=current_user.get("name"),
    )

    if data.current_password == data.new_password:
        raise HTTPException(status_code=400, detail="New password must differ from current password")

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    current_jti = current_user.get("current_session_id")
    new_access_token = None
    new_refresh_token = None

    with get_db() as conn:
        user = conn.execute(
            "SELECT * FROM users WHERE id = ?", (current_user["id"],)
        ).fetchone()

        if not user or not verify_password(data.current_password, user["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect")

        new_hash = get_password_hash(data.new_password)
        new_tv = (int(user["token_version"] or 0) if "token_version" in user.keys() else 0) + 1

        conn.execute(
            """
            UPDATE users
            SET password_hash = ?, token_version = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_hash, new_tv, now_iso, current_user["id"]),
        )
        conn.execute(
            "UPDATE password_reset_tokens SET is_used = 1 WHERE user_id = ? AND is_used = 0",
            (current_user["id"],),
        )

        if data.revoke_other_sessions and current_jti:
            conn.execute(
                "UPDATE user_sessions SET is_revoked = 1 WHERE user_id = ? AND id != ?",
                (current_user["id"], current_jti),
            )
        elif data.revoke_other_sessions:
            conn.execute(
                "UPDATE user_sessions SET is_revoked = 1 WHERE user_id = ?",
                (current_user["id"],),
            )

        # Rotate current session tokens so the user stays signed in with the new token_version
        if current_jti:
            new_refresh_token, new_refresh_exp = create_refresh_token(
                current_user["id"], current_jti, token_version=new_tv
            )
            new_access_token = create_access_token(
                data={
                    "sub": user["id"],
                    "name": user["name"],
                    "email": user["email"],
                    "role": user["role"] or "user",
                },
                session_id=current_jti,
                token_version=new_tv,
            )
            conn.execute(
                """
                UPDATE user_sessions
                SET refresh_token_hash = ?, expires_at = ?, last_used_at = ?
                WHERE id = ? AND user_id = ?
                """,
                (hash_token(new_refresh_token), new_refresh_exp.isoformat(), now_iso, current_jti, current_user["id"]),
            )

    log_event("USER_PASSWORD_CHANGE", {"user_id": current_user["id"]}, user_id=current_user["id"])
    response = {"message": "Password changed successfully"}
    if new_access_token:
        response["token"] = new_access_token
        response["refreshToken"] = new_refresh_token
    return response


@router.delete("/account")
def delete_own_account(data: DeleteAccountRequest, current_user: dict = Depends(get_current_user)):
    """Permanently delete the authenticated user's account and owned audio data."""
    with get_db() as conn:
        user = conn.execute(
            "SELECT password_hash, email FROM users WHERE id = ?", (current_user["id"],)
        ).fetchone()
        if not user or not verify_password(data.password, user["password_hash"]):
            raise HTTPException(status_code=400, detail="Password confirmation failed")

        files_to_delete = cascade_delete_user_data(conn, current_user["id"])

    unlink_files_safely(files_to_delete)
    log_event("USER_ACCOUNT_SELF_DELETED", {"user_id": current_user["id"], "email": user["email"]})
    return {"message": "Account and associated voice data deleted permanently"}
