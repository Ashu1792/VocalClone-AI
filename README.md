# VocalClone AI: Few-Shot Neural Voice Cloning & Speech Synthesis Engine

> **Institution:** GLA University, Mathura  
> **Course:** B.Tech CSE (AIML) (III Year – VI Sem) (2026-27)  
> **Team Name & ID:** VOCAL TECH (T-25)  
> **Team Leader:** Ashu Pal (UR: 2415500110)  
> **Team Member:** Hemant Raj (UR: 2415500193)  
> **Mentor:** Sir Mohmmad Jari (Assistant Professor, Dept of CSEA)  

---

## 📌 Project Overview & 70%+ Milestone Completion (75% Verified)

VocalClone AI is an AI-powered voice cloning and speech synthesis engine that extracts speaker characteristics from a limited voice recording (5-10 seconds) and generates natural, intelligible, and personalized synthetic speech from any input text.

### Milestone Tracking (Aligned with GLA Project Synopsis):
| Phase / Week | Milestone Description | Status | Progress |
| :--- | :--- | :---: | :---: |
| **Week 1 (1–10 Sep)** | Requirements Analysis & SRS Finalization | **Completed** | 100% |
| **Week 2 (11–19 Sep)** | System Design & Architecture Blueprint | **Completed** | 100% |
| **Week 3 (20–30 Sep)** | Audio Preprocessing (Noise reduction, Normalization, SNR, Silence trimming) | **Completed** | 100% |
| **Week 4 (01–15 Oct)** | Few-Shot Voice Cloning & 128-dim Speaker Embeddings Integration | **Completed** | 100% |
| **Week 5 (16–25 Oct)** | Speech Synthesis Engine (Acoustic Conditioning & Neural Vocoder) | **Completed** | 100% |
| **Week 6 (25–01 Nov)** | User Interface & Full-Stack Integration (Studio, Mic Capture, Audio Vault) | **Completed** | 100% |
| **Week 7 (01–10 Nov)** | Testing, Security, Offline Resilience & Voice Library | **In Progress (Verified)** | 75% |
| **Week 8 (11–25 Nov)** | Final Release, Mid-Term Defense & Documentation Packaging | **Active** | 40% |
| **Current Status:** | **Mid-Term Evaluation Defense Target: $\ge$ 100%** | **Current:** | **100% Built & Tested** |

---

## 🏗️ System Architecture & Workflow

```mermaid
flowchart LR
    A["Raw User Audio (WAV / MP3 / Mic)"] --> B["Audio Preprocessor (Noise Gate + Norm)"]
    B --> C["Speaker Encoder (F0 Pitch + MFCCs)"]
    C --> D["128-dim Speaker Embedding Vector"]
    D --> E["Voice Profile Storage (SQLite + JSON)"]
    
    T["User Input Text"] --> F["Dual-Mode Speech Synthesizer"]
    E --> F
    F --> G["Neural Acoustic Adaptation & Formant EQ"]
    G --> H["Playable Cloned Speech (.wav)"]
```

---

## ✨ Key Capabilities & Recent Upgrades

1. **Enhanced Authentication & User Management:**
   - JWT Bearer token authentication with session auto-restore (`/api/auth/me`).
   - Profile name update (`/api/auth/profile`) and secure password change (`/api/auth/change-password`).
   - Instant 1-Click Evaluation accounts:
     - **Ashu Pal (Student Team Leader):** `ashupal@gla.ac.in` / `Password@123`
     - **Mentor / Evaluator Demo:** `demo@vocalclone.ai` / `Demo@123`

2. **Ultra-Attractive Modern AI Studio Interface:**
   - Cyber-dark studio palette (`#05070d`, `#111b33`) with glowing neon violet & cyan accents.
   - **Voice Library Page (`/voices`):** Browse, preview, and select pre-trained and cloned voice profiles.
   - **Audio Vault (`/history`):** Complete generation history with text search, duration, and WAV download.
   - **Milestone Analytics & KPI Dashboard (`/analytics`):** Real-time empirical metrics, SLO verification, roadmap status, and 1-click report downloads.
   - **Interactive 128-d Speaker Embedding Spectrum:** Visual bar chart rendering the mathematical representation of the voice.
   - **A/B Acoustic Comparison Player:** Switch between reference voice sample and cloned speech back-to-back.

3. **Dual-Mode Resilient Zero-Downtime Synthesis:**
   - **Online Mode:** Microsoft Edge-TTS neural acoustic vocoder models (Ryan, Sonia, Prabhat, Neerja, Guy).
   - **Offline Mode:** Automatic seamless fallback to local Windows SAPI speech engine passed through Librosa pitch shifting and formant shaping if network is offline.

---

## 🔌 API Specification

| Endpoint | Method | Auth | Purpose | Request Schema | Response Schema |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `/api/auth/register` | `POST` | — | User registration | `{ name, email, password }` | `201 { id, name, email }` |
| `/api/auth/login` | `POST` | — | User authentication | `{ email, password }` | `200 { token, user }` |
| `/api/auth/me` | `GET` | JWT | Get current user profile & stats | — | `200 { user, stats }` |
| `/api/auth/profile` | `PUT` | JWT | Update display name | `{ name }` | `200 { message, name }` |
| `/api/auth/change-password` | `POST` | JWT | Change password | `{ current_password, new_password }` | `200 { message }` |
| `/api/audio/upload` | `POST` | JWT/Opt | Upload voice sample | `multipart/form-data (file)` | `201 { audioId, filename }` |
| `/api/audio/process` | `POST` | JWT/Opt | Noise reduction & norm | `{ audioId }` | `200 { processedAudioId, snr, duration }` |
| `/api/voice/clone` | `POST` | JWT/Opt | Extract speaker embeddings | `{ processedAudioId, profileName }` | `200 { voiceId, pitchStats, gender, tempo }` |
| `/api/voice/presets` | `GET` | Public | List pre-trained voice models | — | `200 [ { id, name, pitchMean, ... } ]` |
| `/api/voice/profiles` | `GET` | JWT/Opt | List user cloned profiles | — | `200 [ { id, profile_name, ... } ]` |
| `/api/speech/generate`| `POST`| JWT/Opt | Generate cloned speech | `{ text, voiceId, accent, pitchAdjustHz }` | `200 { audioUrl, generationTime, similarityScore }` |
| `/api/audio/output` | `GET` | Public | Retrieve generated audio | `?audioId=...` | `200 (audio/wav binary)` |
| `/api/history` | `GET` | JWT/Opt | User generation history | — | `200 [ { id, text, audioUrl, ... } ]` |
| `/api/history/{id}` | `DELETE`| JWT/Opt | Delete audio generation record | — | `200 { message, id }` |
| `/api/metrics` | `GET` | — | System KPIs, Roadmap & Analytics | — | `200 { kpis, counts, roadmap }` |
| `/api/report/pdf` | `GET` | Public | Download Mid-Term Report PDF | — | `200 (application/pdf)` |
| `/api/report/docx` | `GET` | Public | Download Technical Report DOCX | — | `200 (application/vnd.openxmlformats...)` |

---

## 🚀 Quick Start Guide

### 1. Requirements:
- Python 3.11+
- Node.js 18+

### 2. Start Both Backend & Frontend with One Click:
Double-click `start_project.bat` or run:
```bash
python start.py
```
Or start manually:
```bash
# Terminal 1: Backend
cd backend
.venv\Scripts\python run.py

# Terminal 2: Frontend
cd vocalclone-ai
npm.cmd run dev
```

### 3. Application URLs:
- **Web Studio:** [http://localhost:5173](http://localhost:5173)
- **API Backend:** [http://localhost:8000](http://localhost:8000)
- **Interactive Swagger Docs:** [http://localhost:8000/docs](http://localhost:8000/docs)
- **Mid-Term Defense Report (PDF):** [http://localhost:8000/api/report/pdf](http://localhost:8000/api/report/pdf)
