import re
import uuid
from typing import Optional
from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel, Field
from app.database import get_db_connection, log_event
from app.auth import get_password_hash, verify_password, create_access_token, get_current_user

router = APIRouter(prefix="/auth", tags=["Authentication"])

EMAIL_REGEX = r"^[\w\.-]+@[\w\.-]+\.\w+$"

class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=4, max_length=128)

class LoginRequest(BaseModel):
    email: str
    password: str

class UpdateProfileRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=4, max_length=128)

def ensure_demo_users():
    """Ensure standard demo and student accounts exist for instant 1-click evaluation."""
    try:
        conn = get_db_connection()
        demo_accounts = [
            ("Demo Evaluator", "demo@vocalclone.ai", "Demo@123"),
            ("Ashu Pal", "ashupal@gla.ac.in", "Password@123"),
            ("GLA Student", "student@gla.ac.in", "Password@123")
        ]
        for name, email, pw in demo_accounts:
            existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
            if not existing:
                u_id = str(uuid.uuid4())
                pw_hash = get_password_hash(pw)
                conn.execute(
                    "INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)",
                    (u_id, name, email, pw_hash)
                )
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Demo user init warning: {e}")

# Run demo user seeding on router load
ensure_demo_users()

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(data: RegisterRequest):
    name = data.name.strip()
    email = data.email.strip().lower()
    password = data.password

    if not name or not email or not password:
        raise HTTPException(status_code=400, detail="Name, email, and password are required")

    if not re.match(EMAIL_REGEX, email):
        raise HTTPException(status_code=400, detail="Invalid email address format")

    if len(password) < 4:
        raise HTTPException(status_code=400, detail="Password must be at least 4 characters")

    conn = get_db_connection()
    existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if existing:
        conn.close()
        raise HTTPException(status_code=400, detail="Email is already registered. Please sign in.")

    user_id = str(uuid.uuid4())
    pw_hash = get_password_hash(password)

    conn.execute(
        "INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)",
        (user_id, name, email, pw_hash)
    )
    conn.commit()
    conn.close()

    log_event("USER_REGISTER", {"user_id": user_id, "email": email})
    return {
        "id": user_id,
        "name": name,
        "email": email,
        "message": "User registered successfully"
    }

@router.post("/login")
def login(data: LoginRequest):
    email = data.email.strip().lower()
    password = data.password

    if not email or not password:
        raise HTTPException(status_code=400, detail="Email and password are required")

    conn = get_db_connection()
    user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    conn.close()

    if not user or not verify_password(password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    access_token = create_access_token(data={"sub": user["id"], "name": user["name"], "email": user["email"]})
    log_event("USER_LOGIN", {"user_id": user["id"], "email": email})

    return {
        "token": access_token,
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "created_at": user["created_at"] if "created_at" in user.keys() else None
        }
    }

@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    """Fetch authenticated user profile along with personalized usage stats."""
    conn = get_db_connection()
    user_id = current_user["id"]

    # Calculate user-specific counts
    profiles_count = conn.execute(
        "SELECT COUNT(*) FROM voice_profiles WHERE user_id = ?",
        (user_id,)
    ).fetchone()[0]

    generations_count = conn.execute(
        "SELECT COUNT(*) FROM speech_requests WHERE user_id = ?",
        (user_id,)
    ).fetchone()[0]

    last_gen = conn.execute(
        "SELECT created_at FROM speech_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
        (user_id,)
    ).fetchone()

    conn.close()

    return {
        "user": {
            "id": current_user["id"],
            "name": current_user["name"],
            "email": current_user["email"],
            "created_at": current_user.get("created_at"),
        },
        "stats": {
            "profilesCount": profiles_count,
            "generationsCount": generations_count,
            "lastGeneration": last_gen[0] if last_gen else None,
            "accountStatus": "Verified AIML Student / Researcher"
        }
    }

@router.put("/profile")
def update_profile(data: UpdateProfileRequest, current_user: dict = Depends(get_current_user)):
    """Update current user's display name."""
    new_name = data.name.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Name cannot be empty")

    conn = get_db_connection()
    conn.execute(
        "UPDATE users SET name = ? WHERE id = ?",
        (new_name, current_user["id"])
    )
    conn.commit()
    conn.close()

    log_event("USER_PROFILE_UPDATE", {"user_id": current_user["id"], "new_name": new_name})
    return {"message": "Profile updated successfully", "name": new_name}

@router.post("/change-password")
def change_password(data: ChangePasswordRequest, current_user: dict = Depends(get_current_user)):
    """Change user password after verifying the current password."""
    if len(data.new_password) < 4:
        raise HTTPException(status_code=400, detail="New password must be at least 4 characters")

    conn = get_db_connection()
    user = conn.execute("SELECT password_hash FROM users WHERE id = ?", (current_user["id"],)).fetchone()

    if not user or not verify_password(data.current_password, user["password_hash"]):
        conn.close()
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    new_hash = get_password_hash(data.new_password)
    conn.execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        (new_hash, current_user["id"])
    )
    conn.commit()
    conn.close()

    log_event("USER_PASSWORD_CHANGE", {"user_id": current_user["id"]})
    return {"message": "Password changed successfully"}
