import json
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from .config import DATA_DIR, DEFAULT_MODEL


class DetectionSettings(BaseModel):
    model_name: str = Field(default=DEFAULT_MODEL)
    fire_confidence: float = Field(default=0.20, ge=0.05, le=0.95)
    smoke_confidence: float = Field(default=0.12, ge=0.05, le=0.95)
    iou_threshold: float = Field(default=0.25, ge=0.1, le=0.9)
    voice_alert_enabled: bool = Field(default=True)


class DetectionSummary(BaseModel):
    total_frames: int
    fps: float
    duration_sec: float
    fire_frames: int
    smoke_frames: int
    max_fire_confidence: float
    max_smoke_confidence: float
    first_fire_sec: Optional[float] = None
    first_smoke_sec: Optional[float] = None
    total_detections: int
    peak_fire_area_ratio: float = 0.0


class DetectionRecord(BaseModel):
    job_id: str
    filename: str
    created_at: str
    model_name: str
    fire_detected: bool
    smoke_detected: bool
    alert_triggered: bool
    alert_message: str
    video_url: str
    summary: DetectionSummary
    severity_score: float = 0.0
    severity_level: str = "NONE"


class JsonStorage:
    """Thread-safe JSON storage for detection settings and history."""

    def __init__(self, data_dir: Path = DATA_DIR) -> None:
        self._lock = threading.Lock()
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.settings_file = self.data_dir / "settings.json"
        self.history_file = self.data_dir / "history.json"

    def get_settings(self) -> DetectionSettings:
        with self._lock:
            if not self.settings_file.exists():
                default = DetectionSettings()
                self._write_json(self.settings_file, default.model_dump())
                return default
            raw = self._read_json(self.settings_file, {})
            return DetectionSettings(**raw)

    def update_settings(self, settings: DetectionSettings) -> DetectionSettings:
        with self._lock:
            self._write_json(self.settings_file, settings.model_dump())
            return settings

    def list_history(self) -> List[DetectionRecord]:
        with self._lock:
            items = self._read_json(self.history_file, [])
            return [DetectionRecord(**item) for item in items]

    def get_history_item(self, job_id: str) -> Optional[DetectionRecord]:
        for item in self.list_history():
            if item.job_id == job_id:
                return item
        return None

    def add_history_item(self, record: DetectionRecord) -> None:
        with self._lock:
            items = self._read_json(self.history_file, [])
            items.insert(0, record.model_dump())
            # Keep most recent 100 records
            self._write_json(self.history_file, items[:100])

    def delete_history_item(self, job_id: str) -> Optional[DetectionRecord]:
        with self._lock:
            items = self._read_json(self.history_file, [])
            kept: List[Dict[str, Any]] = []
            removed: Optional[Dict[str, Any]] = None
            for item in items:
                if item.get("job_id") == job_id and removed is None:
                    removed = item
                else:
                    kept.append(item)
            if removed is not None:
                self._write_json(self.history_file, kept)
                return DetectionRecord(**removed)
            return None

    @staticmethod
    def _read_json(path: Path, default: Any) -> Any:
        if not path.exists():
            return default
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return default

    @staticmethod
    def _write_json(path: Path, payload: Any) -> None:
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
