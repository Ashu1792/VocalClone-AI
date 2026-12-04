from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.database import init_db
from app.config import GENERATED_DIR, PROCESSED_DIR
from app.routers import auth_router, audio_router, voice_router, speech_router, metrics_router

# Initialize database tables on startup
init_db()

app = FastAPI(
    title="VocalClone AI API",
    description="Few-Shot Neural Voice Cloning & Speech Synthesis Engine API",
    version="1.0.0"
)

# Enable CORS for React frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include Routers under /api
app.include_router(auth_router.router, prefix="/api")
app.include_router(audio_router.router, prefix="/api")
app.include_router(voice_router.router, prefix="/api")
app.include_router(speech_router.router, prefix="/api")
app.include_router(metrics_router.router, prefix="/api")

@app.get("/")
def root():
    return {
        "project": "VocalClone AI",
        "description": "Few-Shot Neural Voice Cloning & Speech Synthesis Engine",
        "institution": "GLA University",
        "docs_url": "/docs",
        "status": "online"
    }
