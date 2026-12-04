from datetime import datetime, timezone
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.auth import (
    get_password_hash,
    require_admin,
    to_utc_iso,
    validate_display_name,
    validate_email,
    validate_password_strength,
)
from app.database import (
    cascade_delete_user_data,
    get_db,
    log_event,
    unlink_files_safely,
)

router = APIRouter(prefix="/users", tags=["User Management"])


class AdminCreateUserRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=3, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)
    role: Literal["user", "admin"] = "user"
    is_active: bool = True
    organization: str = Field(default="GLA University", max_length=120)


class AdminUpdateUserRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Optional[str] = Field(default=None, min_length=3, max_length=150)
    role: Optional[Literal["user", "admin"]] = None
    is_active: Optional[bool] = None
    organization: Optional[str] = Field(default=None, max_length=120)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=1, max_length=128)


def _format_admin_user(row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"] or "user",
        "is_active": bool(row["is_active"]),
        "organization": row["organization"] or "GLA University",
        "last_login": to_utc_iso(row["last_login"]),
        "created_at": to_utc_iso(row["created_at"]),
        "updated_at": to_utc_iso(row["updated_at"]),
        "profilesCount": row["profiles_count"] if "profiles_count" in keys else 0,
        "samplesCount": row["samples_count"] if "samples_count" in keys else 0,
        "generationsCount": row["generations_count"] if "generations_count" in keys else 0,
        "activeSessionsCount": row["active_sessions_count"] if "active_sessions_count" in keys else 0,
    }


@router.get("")
def list_users(
    q: str = Query(default="", max_length=100),
    role: Optional[Literal["all", "user", "admin"]] = Query(default="all"),
    status_filter: Optional[Literal["all", "active", "inactive"]] = Query(default="all", alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admin_user: dict = Depends(require_admin),
):
    """List users from SQLite with aggregated usage counts, filtering, and summary metrics."""
    where_clauses = []
    params = []

    search = q.strip().lower()
    if search:
        where_clauses.append("(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(u.organization, '')) LIKE ?)")
        like_term = f"%{search}%"
        params.extend([like_term, like_term, like_term])

    if role and role != "all":
        where_clauses.append("u.role = ?")
        params.append(role)

    if status_filter == "active":
        where_clauses.append("u.is_active = 1")
    elif status_filter == "inactive":
        where_clauses.append("u.is_active = 0")

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT
                u.id, u.name, u.email, u.role, u.is_active, u.organization,
                u.last_login, u.created_at, u.updated_at,
                (SELECT COUNT(*) FROM voice_profiles vp WHERE vp.user_id = u.id) AS profiles_count,
                (SELECT COUNT(*) FROM voice_samples vs WHERE vs.user_id = u.id) AS samples_count,
                (SELECT COUNT(*) FROM speech_requests sr WHERE sr.user_id = u.id) AS generations_count,
                (SELECT COUNT(*) FROM user_sessions us WHERE us.user_id = u.id AND us.is_revoked = 0) AS active_sessions_count
            FROM users u
            {where_sql}
            ORDER BY u.created_at DESC
            LIMIT ? OFFSET ?
            """,
            (*params, limit, offset),
        ).fetchall()

        filtered_total = conn.execute(
            f"SELECT COUNT(*) FROM users u {where_sql}",
            tuple(params),
        ).fetchone()[0]

        summary_row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS active,
                COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END), 0) AS inactive,
                COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS admins
            FROM users
            """
        ).fetchone()

    return {
        "users": [_format_admin_user(r) for r in rows],
        "total": filtered_total,
        "summary": {
            "total": summary_row["total"],
            "active": summary_row["active"],
            "inactive": summary_row["inactive"],
            "admins": summary_row["admins"],
        },
    }


@router.get("/logs/activity")
def get_activity_logs(
    limit: int = Query(default=50, ge=1, le=200),
    event_type: str = Query(default="", max_length=80),
    admin_user: dict = Depends(require_admin),
):
    """Fetch recent audit logs from system_logs with user context."""
    where_sql = ""
    params = []
    if event_type.strip():
        where_sql = "WHERE LOWER(l.event_type) LIKE ?"
        params.append(f"%{event_type.strip().lower()}%")

    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT l.id, l.event_type, l.user_id, l.details, l.created_at,
                   u.name AS user_name, u.email AS user_email
            FROM system_logs l
            LEFT JOIN users u ON l.user_id = u.id
            {where_sql}
            ORDER BY l.id DESC
            LIMIT ?
            """,
            (*params, limit),
        ).fetchall()

    results = []
    for r in rows:
        item = dict(r)
        item["created_at"] = to_utc_iso(item.get("created_at"))
        results.append(item)
    return results


@router.post("", status_code=status.HTTP_201_CREATED)
def create_user(data: AdminCreateUserRequest, admin_user: dict = Depends(require_admin)):
    """Create a new user directly in the SQLite database (admin only)."""
    name = validate_display_name(data.name)
    email = validate_email(data.email)
    validate_password_strength(data.password, email=email, name=name)
    organization = data.organization.strip() or "GLA University"

    user_id = str(uuid.uuid4())
    pw_hash = get_password_hash(data.password)

    with get_db() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="Email is already registered")

        conn.execute(
            """
            INSERT INTO users (id, name, email, password_hash, role, is_active, organization)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, name, email, pw_hash, data.role, 1 if data.is_active else 0, organization),
        )
        conn.execute(
            "INSERT OR IGNORE INTO user_preferences (user_id, theme) VALUES (?, 'light')",
            (user_id,),
        )
        created = conn.execute(
            """
            SELECT u.*, 0 AS profiles_count, 0 AS samples_count, 0 AS generations_count, 0 AS active_sessions_count
            FROM users u WHERE u.id = ?
            """,
            (user_id,),
        ).fetchone()

    log_event(
        "ADMIN_USER_CREATED",
        {"created_user_id": user_id, "email": email, "role": data.role, "by": admin_user["id"]},
        user_id=admin_user["id"],
    )
    return {"message": "User created successfully", "user": _format_admin_user(created)}


@router.get("/{user_id}")
def get_user_detail(user_id: str, admin_user: dict = Depends(require_admin)):
    """Get detailed database record and recent activity for a specific user."""
    with get_db() as conn:
        user_row = conn.execute(
            """
            SELECT
                u.*,
                (SELECT COUNT(*) FROM voice_profiles vp WHERE vp.user_id = u.id) AS profiles_count,
                (SELECT COUNT(*) FROM voice_samples vs WHERE vs.user_id = u.id) AS samples_count,
                (SELECT COUNT(*) FROM speech_requests sr WHERE sr.user_id = u.id) AS generations_count,
                (SELECT COUNT(*) FROM user_sessions us WHERE us.user_id = u.id AND us.is_revoked = 0) AS active_sessions_count
            FROM users u
            WHERE u.id = ?
            """,
            (user_id,),
        ).fetchone()

        if not user_row:
            raise HTTPException(status_code=404, detail="User not found")

        profiles = conn.execute(
            """
            SELECT id, profile_name, pitch_mean, gender_est, created_at
            FROM voice_profiles WHERE user_id = ?
            ORDER BY created_at DESC LIMIT 10
            """,
            (user_id,),
        ).fetchall()

        generations = conn.execute(
            """
            SELECT id, input_text, generation_time_sec, similarity_score, created_at
            FROM speech_requests WHERE user_id = ?
            ORDER BY created_at DESC LIMIT 10
            """,
            (user_id,),
        ).fetchall()

    recent_profiles = []
    for p in profiles:
        item = dict(p)
        item["created_at"] = to_utc_iso(item.get("created_at"))
        recent_profiles.append(item)

    recent_generations = []
    for g in generations:
        item = dict(g)
        item["created_at"] = to_utc_iso(item.get("created_at"))
        recent_generations.append(item)

    return {
        "user": _format_admin_user(user_row),
        "recentProfiles": recent_profiles,
        "recentGenerations": recent_generations,
    }


@router.patch("/{user_id}")
def update_user(
    user_id: str,
    data: AdminUpdateUserRequest,
    admin_user: dict = Depends(require_admin),
):
    """Update a user's name, email, role, active status, or organization."""
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="User not found")

        if user_id == admin_user["id"]:
            if data.is_active is False:
                raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
            if data.role and data.role != "admin":
                raise HTTPException(status_code=400, detail="You cannot remove your own admin role")

        new_name = data.name.strip() if data.name is not None else existing["name"]
        if len(new_name) < 2:
            raise HTTPException(status_code=400, detail="Name must be at least 2 characters")

        new_email = existing["email"]
        if data.email is not None:
            candidate_email = validate_email(data.email)
            dup = conn.execute(
                "SELECT id FROM users WHERE email = ? AND id != ?", (candidate_email, user_id)
            ).fetchone()
            if dup:
                raise HTTPException(status_code=400, detail="Email is already in use by another user")
            new_email = candidate_email

        new_role = data.role if data.role is not None else (existing["role"] or "user")
        new_active = (1 if data.is_active else 0) if data.is_active is not None else existing["is_active"]
        new_org = (
            data.organization.strip()
            if data.organization is not None
            else (existing["organization"] or "GLA University")
        )

        conn.execute(
            """
            UPDATE users
            SET name = ?, email = ?, role = ?, is_active = ?, organization = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_name, new_email, new_role, new_active, new_org, now_iso, user_id),
        )

        # Revoke active sessions and unlock if reactivated
        if new_active == 0:
            conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE user_id = ?", (user_id,))
        elif new_active == 1 and existing["is_active"] == 0:
            conn.execute(
                "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?",
                (user_id,),
            )

        updated = conn.execute(
            """
            SELECT
                u.*,
                (SELECT COUNT(*) FROM voice_profiles vp WHERE vp.user_id = u.id) AS profiles_count,
                (SELECT COUNT(*) FROM voice_samples vs WHERE vs.user_id = u.id) AS samples_count,
                (SELECT COUNT(*) FROM speech_requests sr WHERE sr.user_id = u.id) AS generations_count,
                (SELECT COUNT(*) FROM user_sessions us WHERE us.user_id = u.id AND us.is_revoked = 0) AS active_sessions_count
            FROM users u WHERE u.id = ?
            """,
            (user_id,),
        ).fetchone()

    log_event(
        "ADMIN_USER_UPDATED",
        {"target_user_id": user_id, "role": new_role, "is_active": bool(new_active), "by": admin_user["id"]},
        user_id=admin_user["id"],
    )
    return {"message": "User updated successfully", "user": _format_admin_user(updated)}


@router.post("/{user_id}/reset-password")
def reset_user_password(
    user_id: str,
    data: AdminResetPasswordRequest,
    admin_user: dict = Depends(require_admin),
):
    """Reset a user's password and revoke all their active sessions."""
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        existing = conn.execute("SELECT id, name, email FROM users WHERE id = ?", (user_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="User not found")

        validate_password_strength(
            data.new_password, email=existing["email"], name=existing["name"]
        )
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
            (new_hash, now_iso, user_id),
        )
        conn.execute("UPDATE user_sessions SET is_revoked = 1 WHERE user_id = ?", (user_id,))
        conn.execute("UPDATE password_reset_tokens SET is_used = 1 WHERE user_id = ? AND is_used = 0", (user_id,))

    log_event(
        "ADMIN_PASSWORD_RESET",
        {"target_user_id": user_id, "by": admin_user["id"]},
        user_id=admin_user["id"],
    )
    return {"message": f"Password reset and sessions revoked for {existing['email']}"}


@router.delete("/{user_id}")
def delete_user(user_id: str, admin_user: dict = Depends(require_admin)):
    """Delete a user and cascade-remove all their database records and audio files."""
    if user_id == admin_user["id"]:
        raise HTTPException(status_code=400, detail="You cannot delete your own admin account from here")

    with get_db() as conn:
        existing = conn.execute("SELECT id, email FROM users WHERE id = ?", (user_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="User not found")

        files_to_delete = cascade_delete_user_data(conn, user_id)

    unlink_files_safely(files_to_delete)
    log_event(
        "ADMIN_USER_DELETED",
        {"deleted_user_id": user_id, "email": existing["email"], "by": admin_user["id"]},
        user_id=admin_user["id"],
    )
    return {"message": "User deleted successfully", "id": user_id}
