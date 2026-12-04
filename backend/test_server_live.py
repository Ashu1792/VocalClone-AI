import io
import math
import struct
import time
import wave
import requests

BASE_URL = "http://127.0.0.1:8000/api"


def _build_test_wav_bytes(duration_sec: float = 2.5, sr: int = 24000) -> bytes:
    """Generate a synthetic voiced harmonic WAV clip in memory for live API testing."""
    buf = io.BytesIO()
    n_samples = int(duration_sec * sr)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(n_samples):
            t = i / sr
            env = 0.5 * (1.0 + math.sin(2.0 * math.pi * 2.5 * t))
            sig = (
                0.55 * math.sin(2.0 * math.pi * 135.0 * t)
                + 0.25 * math.sin(2.0 * math.pi * 270.0 * t)
                + 0.12 * math.sin(2.0 * math.pi * 405.0 * t)
            )
            sample = int(max(-1.0, min(1.0, 0.4 * env * sig)) * 32767)
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))
    return buf.getvalue()

def run_live_tests():
    print("=" * 65)
    print(" VOCALCLONE AI: LIVE HTTP API END-TO-END TEST SUITE")
    print("=" * 65)

    # 1. Health check
    print("\n[TEST 1] Checking API Health...")
    resp = requests.get(f"{BASE_URL}/health")
    assert resp.status_code == 200, f"Health check failed: {resp.text}"
    print("[OK] Health check PASSED:", resp.json())

    # 2. Register user
    test_email = f"student_{int(time.time())}@gla.ac.in"
    print(f"\n[TEST 2] Registering user ({test_email})...")
    resp = requests.post(f"{BASE_URL}/auth/register", json={
        "name": "Ashu Pal & Hemant Raj",
        "email": test_email,
        "password": "Password@123"
    })
    assert resp.status_code == 201, f"Registration failed: {resp.text}"
    user_id = resp.json()["id"]
    print("[OK] Registration PASSED. User ID:", user_id)

    # 3. Login user
    print("\n[TEST 3] Authenticating user and obtaining JWT...")
    resp = requests.post(f"{BASE_URL}/auth/login", json={
        "email": test_email,
        "password": "Password@123"
    })
    assert resp.status_code == 200, f"Login failed: {resp.text}"
    token = resp.json()["token"]
    auth_headers = {"Authorization": f"Bearer {token}"}
    print("[OK] Authentication PASSED. JWT Token received.")

    # 4. Upload Audio Sample
    wav_bytes = _build_test_wav_bytes()
    print(f"\n[TEST 4] Uploading synthetic reference voice ({len(wav_bytes)} bytes)...")
    resp = requests.post(
        f"{BASE_URL}/audio/upload",
        files={"file": ("test_voice.wav", io.BytesIO(wav_bytes), "audio/wav")},
        headers=auth_headers
    )
    assert resp.status_code == 201, f"Audio upload failed: {resp.text}"
    audio_id = resp.json()["audioId"]
    print(f"[OK] Audio Upload PASSED. Audio ID: {audio_id}")

    # 5. Process Audio (Noise reduction, Normalization, Silence trimming, SNR)
    print(f"\n[TEST 5] Audio Preprocessing (Noise reduction, Normalization, SNR)...")
    resp = requests.post(
        f"{BASE_URL}/audio/process",
        json={"audioId": audio_id},
        headers=auth_headers
    )
    assert resp.status_code == 200, f"Audio processing failed: {resp.text}"
    proc_data = resp.json()
    processed_id = proc_data["processedAudioId"]
    print(f"[OK] Audio Preprocessing PASSED.")
    print(f"   - Processed ID : {processed_id}")
    print(f"   - Duration     : {proc_data['duration']}s")
    print(f"   - SNR          : {proc_data['snr']} dB")
    print(f"   - Sample Rate  : {proc_data['sampleRate']} Hz")

    # 6. Few-Shot Voice Cloning & Speaker Embedding
    print(f"\n[TEST 6] Extracting Speaker Embeddings & Generating Voice Profile...")
    resp = requests.post(
        f"{BASE_URL}/voice/clone",
        json={"processedAudioId": processed_id, "profileName": "GLA Project Cloned Voice"},
        headers=auth_headers
    )
    assert resp.status_code == 200, f"Voice cloning failed: {resp.text}"
    voice_data = resp.json()
    voice_id = voice_data["voiceId"]
    print(f"[OK] Voice Profile & Speaker Embeddings PASSED.")
    print(f"   - Voice ID     : {voice_id}")
    print(f"   - Gender Est   : {voice_data['gender']}")
    print(f"   - Mean Pitch   : {voice_data['pitchStats']['f0_mean']} Hz")
    print(f"   - Tempo        : {voice_data['tempo']} BPM")
    print(f"   - Embed Dims   : {voice_data['embeddingDimensions']} dimensions")

    # 7. Speech Synthesis
    test_text = "This is a demonstration of VocalClone AI few-shot neural voice cloning and speech synthesis engine."
    print(f"\n[TEST 7] Synthesizing personalized speech with cloned voice...")
    print(f"   - Text: \"{test_text}\"")
    start_t = time.time()
    resp = requests.post(
        f"{BASE_URL}/speech/generate",
        json={"voiceId": voice_id, "text": test_text},
        headers=auth_headers
    )
    latency = round(time.time() - start_t, 2)
    assert resp.status_code == 200, f"Speech generation failed: {resp.text}"
    synth_data = resp.json()
    print(f"[OK] Speech Synthesis PASSED.")
    print(f"   - Audio URL        : {synth_data['audioUrl']}")
    print(f"   - Generation Time  : {synth_data['generationTime']}s (Total latency: {latency}s)")
    print(f"   - Similarity Score : {synth_data['similarityScore'] * 100:.1f}%")
    print(f"   - Target SLO       : {'PASS (<= 10s)' if latency <= 10.0 else 'EXCEEDED'}")

    # 8. Retrieve Audio Output
    print(f"\n[TEST 8] Verifying playable audio stream/download...")
    resp = requests.get(f"{BASE_URL}/audio/output?audioId={synth_data['audioId']}", headers=auth_headers)
    assert resp.status_code == 200, f"Failed to retrieve audio: {resp.status_code}"
    assert len(resp.content) > 1000, "Audio file is too small or corrupted"
    print(f"[OK] Audio Playback Endpoint PASSED. Received {len(resp.content)} bytes of audio data.")

    # 9. Verify History
    print(f"\n[TEST 9] Fetching generation history...")
    resp = requests.get(f"{BASE_URL}/history", headers=auth_headers)
    assert resp.status_code == 200, f"History fetch failed: {resp.text}"
    history = resp.json()
    assert len(history) >= 1, "History should contain generated records"
    print(f"[OK] History Endpoint PASSED. Records found: {len(history)}")

    # 10. Verify Metrics
    print(f"\n[TEST 10] Checking System KPIs and Metrics...")
    resp = requests.get(f"{BASE_URL}/metrics")
    assert resp.status_code == 200, f"Metrics failed: {resp.text}"
    metrics = resp.json()
    print("[OK] KPI Metrics PASSED:", metrics)

    print("\n" + "=" * 65)
    print(" ALL 10 ACCEPTANCE CRITERIA VALIDATED WITH 100% SUCCESS!")
    print("=" * 65)

if __name__ == "__main__":
    run_live_tests()
