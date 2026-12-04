from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import init_db

# Initialize database tables and apply migrations BEFORE loading routers
init_db()

from app.routers import (
    audio_router,
    auth_router,
    metrics_router,
    speech_router,
    users_router,
    voice_router,
)

app = FastAPI(
    title="VocalClone AI API",
    description="Neural Voice Training, Speaker Conditioning & Speech Synthesis Engine",
    version="2.0.0",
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
app.include_router(users_router.router, prefix="/api")
app.include_router(audio_router.router, prefix="/api")
app.include_router(voice_router.router, prefix="/api")
app.include_router(speech_router.router, prefix="/api")
app.include_router(metrics_router.router, prefix="/api")


@app.get("/")
def root():
    return {
        "project": "VocalClone AI",
        "description": "Neural Voice Training & Speech Cloning Studio",
        "docs_url": "/docs",
        "status": "online",
    }
