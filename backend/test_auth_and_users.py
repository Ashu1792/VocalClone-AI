import asyncio
import os
import sys
import tempfile
import time
from pathlib import Path

# Point tests at an isolated temporary SQLite database so production data stays untouched
_tmp_dir = tempfile.TemporaryDirectory()
os.environ["VOCALCLONE_DB_PATH"] = str(Path(_tmp_dir.name) / "test_vocalclone.db")
os.environ["VOCALCLONE_SECRET_KEY"] = "test-secret-key-for-auth-and-user-management-suite-32bytes"

sys.path.insert(0, str(Path(__file__).resolve().parent))

import httpx
import app.routers.auth_router as auth_router_mod
from app.auth import create_access_token, rate_limiter
from app.main import app


async def run_auth_and_user_tests():
    rate_limiter.reset()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        print("=" * 65, flush=True)
        print(" VOCALCLONE AI: AUTH, FORGOT-PASSWORD & SECURITY TEST SUITE", flush=True)
        print("=" * 65, flush=True)

        # 1. Seeded Admin Login
        resp = await client.post("/api/auth/login", json={
            "email": "ashupal@gla.ac.in",
            "password": "Password@123",
        })
        assert resp.status_code == 200, f"Admin login failed: {resp.text}"
        admin_data = resp.json()
        assert admin_data["user"]["role"] == "admin"
        assert "refreshToken" in admin_data
        admin_headers = {"Authorization": f"Bearer {admin_data['token']}"}
        print("[OK] 1. Admin login & refresh token issued")

        # 2. Protected endpoints reject unauthenticated requests & forged sessionless JWT
        resp = await client.get("/api/voice/profiles")
        assert resp.status_code == 401, f"Expected 401 for unauthenticated /voice/profiles, got {resp.status_code}"
        resp = await client.post("/api/speech/generate", json={"text": "hello", "voiceId": "preset-ashu-pal"})
        assert resp.status_code == 401, f"Expected 401 for unauthenticated /speech/generate, got {resp.status_code}"

        forged_token = create_access_token(
            {"sub": admin_data["user"]["id"], "role": "admin"},
            session_id="non-existent-session-id",
        )
        resp = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged_token}"})
        assert resp.status_code == 401, f"Expected 401 for unknown session jti, got {resp.status_code}"
        print("[OK] 2. Protected endpoints & strict session verification enforced")

        # 3. Email and password validation on registration
        bad_email_resp = await client.post("/api/auth/register", json={
            "name": "Bad Email",
            "email": "not-an-email",
            "password": "StrongPass123",
        })
        assert bad_email_resp.status_code == 400

        for weak_pw in ["123456", "lowercaseonly1", "UPPERCASEONLY1", "NoDigitsHere"]:
            weak_resp = await client.post("/api/auth/register", json={
                "name": "Weak Pass User",
                "email": "weakcheck@gla.ac.in",
                "password": weak_pw,
            })
            assert weak_resp.status_code == 400, f"Weak password '{weak_pw}' should be rejected"
        print("[OK] 3. Strict email and strong password validation verified")

        # 4. Register normal user & verify role='user'
        email = f"researcher_{int(time.time())}@gla.ac.in"
        resp = await client.post("/api/auth/register", json={
            "name": "Test Researcher",
            "email": email,
            "password": "StrongPass123",
            "organization": "GLA AIML Lab",
        })
        assert resp.status_code == 201, f"Register failed: {resp.text}"
        reg_user = resp.json()
        assert reg_user["role"] == "user"
        user_id = reg_user["id"]
        print("[OK] 4. User registration persisted in SQLite")

        # 5. Non-admin cannot access /api/users
        resp = await client.post("/api/auth/login", json={"email": email, "password": "StrongPass123"})
        assert resp.status_code == 200
        user_login = resp.json()
        user_headers = {"Authorization": f"Bearer {user_login['token']}"}

        resp = await client.get("/api/users", headers=user_headers)
        assert resp.status_code == 403, f"Expected 403 for non-admin, got {resp.status_code}"
        print("[OK] 5. Non-admin blocked from /api/users (403)")

        # 6. Refresh token rotation
        resp = await client.post("/api/auth/refresh", json={"refreshToken": user_login["refreshToken"]})
        assert resp.status_code == 200, f"Refresh failed: {resp.text}"
        refreshed = resp.json()
        assert refreshed["token"]
        assert refreshed["refreshToken"] != user_login["refreshToken"]
        user_headers = {"Authorization": f"Bearer {refreshed['token']}"}
        print("[OK] 6. Refresh token rotation succeeded")

        # 7. Profile update, multi-session & revoke-other-sessions
        resp = await client.put("/api/auth/profile", json={
            "name": "Updated Researcher",
            "organization": "GLA AI Research",
        }, headers=user_headers)
        assert resp.status_code == 200, f"Profile update failed: {resp.text}"
        assert resp.json()["user"]["organization"] == "GLA AI Research"

        # Second login creates a second active session
        resp2 = await client.post("/api/auth/login", json={"email": email, "password": "StrongPass123"})
        assert resp2.status_code == 200
        second_headers = {"Authorization": f"Bearer {resp2.json()['token']}"}

        resp = await client.get("/api/auth/sessions", headers=user_headers)
        assert resp.status_code == 200
        assert len(resp.json()) >= 2

        resp = await client.post("/api/auth/sessions/revoke-others", headers=user_headers)
        assert resp.status_code == 200
        resp = await client.get("/api/auth/me", headers=second_headers)
        assert resp.status_code == 401, "Other session should be revoked"
        print("[OK] 7. Profile update, active sessions, and revoke-others verified")

        # 8. Brute-force lockout + Forgot Password recovery flow
        captured_codes = {}
        original_sender = auth_router_mod.send_password_reset_email

        def capture_sender(to_email, user_name, code):
            captured_codes[to_email] = code
            return "test-capture"

        auth_router_mod.send_password_reset_email = capture_sender
        try:
            for i in range(5):
                bad_login = await client.post("/api/auth/login", json={"email": email, "password": "WrongPassword1"})
                if i < 4:
                    assert bad_login.status_code == 401
                else:
                    assert bad_login.status_code == 429, f"Expected 429 lockout on 5th failure, got {bad_login.status_code}"

            # Even correct password is blocked while locked
            locked_resp = await client.post("/api/auth/login", json={"email": email, "password": "StrongPass123"})
            assert locked_resp.status_code == 429

            # Request password reset (must NOT leak OTP in response)
            forgot_resp = await client.post("/api/auth/forgot-password", json={"email": email})
            assert forgot_resp.status_code == 200
            forgot_json = forgot_resp.json()
            assert "code" not in forgot_json and "otp" not in forgot_json
            assert email in captured_codes and len(captured_codes[email]) == 6
            otp_code = captured_codes[email]

            # Non-existent email returns identical generic 200 (no user enumeration)
            unknown_forgot = await client.post("/api/auth/forgot-password", json={"email": "nobody_exists@gla.ac.in"})
            assert unknown_forgot.status_code == 200

            # Wrong OTP rejected
            bad_verify = await client.post("/api/auth/verify-reset-code", json={"email": email, "code": "000000"})
            if otp_code != "000000":
                assert bad_verify.status_code == 400

            # Valid OTP returns resetToken
            verify_resp = await client.post("/api/auth/verify-reset-code", json={"email": email, "code": otp_code})
            assert verify_resp.status_code == 200, f"Verify code failed: {verify_resp.text}"
            reset_token = verify_resp.json()["resetToken"]

            # Complete reset -> unlocks account, invalidates old sessions, updates password
            reset_resp = await client.post("/api/auth/reset-password", json={
                "email": email,
                "resetToken": reset_token,
                "new_password": "RecoveredPass99",
            })
            assert reset_resp.status_code == 200, f"Reset password failed: {reset_resp.text}"

            # Previous token is now invalidated (token_version incremented & session revoked)
            old_me = await client.get("/api/auth/me", headers=user_headers)
            assert old_me.status_code == 401

            # Reusing the same resetToken fails
            reuse_resp = await client.post("/api/auth/reset-password", json={
                "email": email,
                "resetToken": reset_token,
                "new_password": "AnotherPass99",
            })
            assert reuse_resp.status_code == 400

            # Login with new password succeeds
            recovered_login = await client.post("/api/auth/login", json={"email": email, "password": "RecoveredPass99"})
            assert recovered_login.status_code == 200, f"Login after reset failed: {recovered_login.text}"
            user_headers = {"Authorization": f"Bearer {recovered_login.json()['token']}"}
            print("[OK] 8. Brute-force lockout & 3-step Forgot Password recovery verified")
        finally:
            auth_router_mod.send_password_reset_email = original_sender

        # 9. Admin lists, updates, suspends, and resets password for users
        resp = await client.get("/api/users", params={"q": "Updated Researcher"}, headers=admin_headers)
        assert resp.status_code == 200, f"List users failed: {resp.text}"
        users_payload = resp.json()
        assert users_payload["total"] >= 1
        assert users_payload["summary"]["total"] >= 4

        # Suspend user
        resp = await client.patch(f"/api/users/{user_id}", json={"is_active": False}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["user"]["is_active"] is False

        # Suspended user token is rejected (403) and login is blocked (403)
        resp = await client.get("/api/auth/me", headers=user_headers)
        assert resp.status_code == 403, f"Expected 403 for suspended token, got {resp.status_code}"
        resp = await client.post("/api/auth/login", json={"email": email, "password": "RecoveredPass99"})
        assert resp.status_code == 403
        print("[OK] 9. Admin suspend immediately blocks active token & login")

        # 10. Re-activate & admin reset password
        resp = await client.patch(f"/api/users/{user_id}", json={"is_active": True, "role": "admin"}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["user"]["role"] == "admin"

        resp = await client.post(f"/api/users/{user_id}/reset-password", json={"new_password": "NewAdminPass99"}, headers=admin_headers)
        assert resp.status_code == 200

        resp = await client.post("/api/auth/login", json={"email": email, "password": "NewAdminPass99"})
        assert resp.status_code == 200
        new_token = resp.json()["token"]
        new_headers = {"Authorization": f"Bearer {new_token}"}
        print("[OK] 10. Admin reactivated user, promoted role, and reset password")

        # 11. User change-password rotates active session token cleanly
        cp_resp = await client.post("/api/auth/change-password", json={
            "current_password": "NewAdminPass99",
            "new_password": "ChangedPass123",
            "revoke_other_sessions": True,
        }, headers=new_headers)
        assert cp_resp.status_code == 200, f"Change password failed: {cp_resp.text}"
        rotated_token = cp_resp.json()["token"]
        rotated_headers = {"Authorization": f"Bearer {rotated_token}"}
        assert (await client.get("/api/auth/me", headers=new_headers)).status_code == 401
        assert (await client.get("/api/auth/me", headers=rotated_headers)).status_code == 200
        print("[OK] 11. Self change-password rotates token_version & preserves active session")

        # 12. Logout revokes token in DB
        resp = await client.post("/api/auth/logout", headers=rotated_headers)
        assert resp.status_code == 200
        resp = await client.get("/api/auth/me", headers=rotated_headers)
        assert resp.status_code == 401, f"Revoked token should return 401, got {resp.status_code}"
        print("[OK] 12. Logout revokes session token in SQLite")

        # 13. Admin creates & deletes a user + checks audit logs
        resp = await client.post("/api/users", json={
            "name": "Temp Account",
            "email": "temp_user@gla.ac.in",
            "password": "SecureLab99",
            "role": "user",
            "organization": "GLA",
            "is_active": True,
        }, headers=admin_headers)
        assert resp.status_code == 201, f"Admin create user failed: {resp.text}"
        temp_id = resp.json()["user"]["id"]

        resp = await client.delete(f"/api/users/{temp_id}", headers=admin_headers)
        assert resp.status_code == 200
        resp = await client.get(f"/api/users/{temp_id}", headers=admin_headers)
        assert resp.status_code == 404

        resp = await client.get("/api/users/logs/activity", headers=admin_headers)
        assert resp.status_code == 200
        assert len(resp.json()) > 0
        print("[OK] 13. Admin create/delete user & audit activity logs verified")

        # 14. User self-delete account
        resp = await client.post("/api/auth/login", json={"email": email, "password": "ChangedPass123"})
        assert resp.status_code == 200
        del_headers = {"Authorization": f"Bearer {resp.json()['token']}"}
        resp = await client.request("DELETE", "/api/auth/account", json={"password": "ChangedPass123"}, headers=del_headers)
        assert resp.status_code == 200, f"Self-delete failed: {resp.text}"
        resp = await client.post("/api/auth/login", json={"email": email, "password": "ChangedPass123"})
        assert resp.status_code == 401
        print("[OK] 14. User self-delete account verified")

        print("\n" + "=" * 65)
        print(" ALL 14 AUTH, FORGOT-PASSWORD & SECURITY TESTS PASSED!")
        print("=" * 65)


if __name__ == "__main__":
    asyncio.run(run_auth_and_user_tests())
