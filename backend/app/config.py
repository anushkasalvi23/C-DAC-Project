import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

MODELS_DIR = BASE_DIR / "models"
SAMPLES_DIR = BASE_DIR / "samples"
UPLOADS_DIR = BASE_DIR / "uploads"
OUTPUTS_DIR = BASE_DIR / "outputs"
DATA_DIR = BASE_DIR / "data"

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip() or None
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY", "").strip() or None
CLERK_ISSUER = os.getenv("CLERK_ISSUER", "").strip() or None
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]

DEFAULT_MODEL = "best_nano_111.pt"
ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".avi", ".mov", ".mkv", ".webm", ".m4v"}


def ensure_directories() -> None:
    for directory in (MODELS_DIR, SAMPLES_DIR, UPLOADS_DIR, OUTPUTS_DIR, DATA_DIR):
        directory.mkdir(parents=True, exist_ok=True)
