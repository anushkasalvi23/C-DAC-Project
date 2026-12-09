from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BASE_DIR / "models"
SAMPLES_DIR = BASE_DIR / "samples"
UPLOADS_DIR = BASE_DIR / "uploads"
OUTPUTS_DIR = BASE_DIR / "outputs"
DATA_DIR = BASE_DIR / "data"

DEFAULT_MODEL = "best_nano_111.pt"
ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".avi", ".mov", ".mkv", ".webm", ".m4v"}


def ensure_directories() -> None:
    for directory in (MODELS_DIR, SAMPLES_DIR, UPLOADS_DIR, OUTPUTS_DIR, DATA_DIR):
        directory.mkdir(parents=True, exist_ok=True)
