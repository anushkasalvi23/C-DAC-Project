import asyncio
import base64
import logging
import shutil
import threading
import uuid
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .config import (
    ALLOWED_ORIGINS,
    ALLOWED_VIDEO_EXTENSIONS,
    MODELS_DIR,
    OUTPUTS_DIR,
    SAMPLES_DIR,
    UPLOADS_DIR,
    ensure_directories,
)
from .auth import authenticate_websocket, require_user
from .db import supabase_client
from .detector import FireSmokeDetector
from .live_incidents import LiveIncident, LiveIncidentTracker
from .severity import compute_severity
from .supabase_storage import SupabaseStorage
from .storage import DetectionRecord, DetectionSettings, JsonStorage

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

json_storage = JsonStorage()
supabase_storage = (
    SupabaseStorage(supabase_client)
    if supabase_client is not None
    else None
)
detector = FireSmokeDetector()

# Pending jobs staged for WebSocket streaming
_pending_jobs: Dict[str, Dict[str, Any]] = {}
_pending_lock = threading.Lock()
_detection_tasks: Set[asyncio.Task] = set()


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_directories()
    settings = json_storage.get_settings()
    try:
        model = detector.get_model(settings.model_name)
        import numpy as np
        dummy = np.zeros((416, 416, 3), dtype=np.uint8)
        model.predict(dummy, imgsz=640, verbose=False)
        if (MODELS_DIR / "best_nano_111.pt").exists():
            nano = detector.get_model("best_nano_111.pt")
            nano.predict(dummy, imgsz=416, verbose=False)
    except Exception as exc:
        logger.warning("Model warm-up skipped: %s", exc)
    yield


app = FastAPI(
    title="Agni-Rakshak — Fire & Smoke Detection API",
    description="YOLO11 real-time fire and smoke video detection backend with WebSockets",
    version="2.0.0",
    lifespan=lifespan,
)
app.state.supabase_client = supabase_client

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class UserProfile(BaseModel):
    email: Optional[str] = None
    full_name: Optional[str] = None


def _get_settings_for_user(user_id: str) -> DetectionSettings:
    if supabase_storage is not None:
        return supabase_storage.get_settings(user_id)
    return json_storage.get_settings()


def _update_settings_for_user(
    user_id: str,
    settings: DetectionSettings,
) -> DetectionSettings:
    if supabase_storage is not None:
        return supabase_storage.update_settings(user_id, settings)
    return json_storage.update_settings(settings)


def _list_history_for_user(user_id: str) -> List[DetectionRecord]:
    if supabase_storage is not None:
        return supabase_storage.list_history(user_id)
    return json_storage.list_history()


def _get_history_item_for_user(
    user_id: str,
    job_id: str,
) -> Optional[DetectionRecord]:
    if supabase_storage is not None:
        return supabase_storage.get_history_item(user_id, job_id)
    return json_storage.get_history_item(job_id)


def _add_history_item_for_user(user_id: str, record: DetectionRecord) -> None:
    if supabase_storage is not None:
        supabase_storage.add_history_item(user_id, record)
    else:
        json_storage.add_history_item(record)


def _delete_history_item_for_user(
    user_id: str,
    job_id: str,
) -> Optional[DetectionRecord]:
    if supabase_storage is not None:
        return supabase_storage.delete_history_item(user_id, job_id)
    return json_storage.delete_history_item(job_id)


def _try_log_activity(
    user_id: str,
    action: str,
    details: Dict[str, Any],
) -> None:
    if supabase_storage is None:
        return
    try:
        supabase_storage.log_activity(user_id, action, details)
    except Exception:
        logger.exception("Could not write %s activity log to Supabase.", action)


def _live_incident_values(incident: LiveIncident) -> Dict[str, Any]:
    return {
        "started_at": incident.started_at.isoformat(),
        "ended_at": (
            incident.ended_at.isoformat()
            if incident.ended_at is not None
            else None
        ),
        "fire_detected": incident.fire_detected,
        "smoke_detected": incident.smoke_detected,
        "max_fire_confidence": incident.max_fire_confidence,
        "max_smoke_confidence": incident.max_smoke_confidence,
        "peak_fire_area_ratio": incident.peak_fire_area_ratio,
        "severity_score": incident.severity_score,
        "severity_level": incident.severity_level,
        "location_label": incident.location_label,
    }


async def _persist_open_incident(user_id: str, incident: LiveIncident) -> None:
    if supabase_storage is None:
        return
    try:
        incident_id = await run_in_threadpool(
            supabase_storage.open_live_incident,
            user_id,
            _live_incident_values(incident),
        )
        incident.incident_id = incident_id
    except Exception:
        logger.exception("Could not persist an opened live incident.")


async def _persist_closed_incident(user_id: str, incident: LiveIncident) -> None:
    if supabase_storage is None or incident.incident_id is None:
        return
    try:
        await run_in_threadpool(
            supabase_storage.close_live_incident,
            user_id,
            incident.incident_id,
            _live_incident_values(incident),
        )
    except Exception:
        logger.exception("Could not persist a closed live incident.")


def _run_detection_job(
    source_path: Path,
    original_filename: str,
    model_name: str,
    fire_confidence: float,
    smoke_confidence: float,
    iou_threshold: float,
    user_id: str,
    job_id: Optional[str] = None,
    on_frame=None,
) -> DetectionRecord:
    job_id = job_id or uuid.uuid4().hex[:12]
    output_filename = f"{job_id}_detected.mp4"
    output_path = OUTPUTS_DIR / output_filename

    fire_detected, smoke_detected, alert_message, summary = detector.process_video(
        input_path=source_path,
        output_path=output_path,
        model_name=model_name,
        fire_confidence=fire_confidence,
        smoke_confidence=smoke_confidence,
        iou_threshold=iou_threshold,
        on_frame=on_frame,
    )

    severity_score, severity_level = compute_severity(
        peak_fire_area_ratio=summary.peak_fire_area_ratio,
        fire_frame_ratio=(
            summary.fire_frames / summary.total_frames
            if summary.total_frames > 0
            else 0.0
        ),
        max_fire_confidence=summary.max_fire_confidence,
        smoke_frame_ratio=(
            summary.smoke_frames / summary.total_frames
            if summary.total_frames > 0
            else 0.0
        ),
        max_smoke_confidence=summary.max_smoke_confidence,
    )
    record = DetectionRecord(
        job_id=job_id,
        filename=original_filename,
        created_at=datetime.now(timezone.utc).isoformat(),
        model_name=model_name,
        fire_detected=fire_detected,
        smoke_detected=smoke_detected,
        alert_triggered=fire_detected or smoke_detected,
        alert_message=alert_message,
        video_url=f"/api/outputs/{output_filename}",
        summary=summary,
        severity_score=severity_score,
        severity_level=severity_level,
    )
    try:
        _add_history_item_for_user(user_id, record)
    except Exception:
        logger.exception(
            "Could not persist detection history; returning the completed detection."
        )
    _try_log_activity(
        user_id,
        "detection_complete",
        {"job_id": job_id, "filename": original_filename},
    )
    return record


@app.get("/api/health")
def health_check():
    settings = json_storage.get_settings()
    models = sorted(p.name for p in MODELS_DIR.glob("*.pt"))
    return {
        "status": "ok",
        "active_model": settings.model_name,
        "available_models": models,
    }


@app.post("/api/me")
async def upsert_current_user(
    profile: UserProfile,
    user_id: str = Depends(require_user),
):
    if supabase_client is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase user storage is not configured.",
        )

    last_seen_at = datetime.now(timezone.utc).isoformat()
    try:
        await run_in_threadpool(
            lambda: supabase_client.table("users")
            .upsert(
                {
                    "id": user_id,
                    "email": profile.email,
                    "full_name": profile.full_name,
                    "last_seen_at": last_seen_at,
                },
                on_conflict="id",
            )
            .execute()
        )
    except Exception as exc:
        logger.exception("Could not upsert the signed-in user in Supabase.")
        raise HTTPException(
            status_code=503,
            detail="User profile storage is unavailable.",
        ) from exc
    return {
        "id": user_id,
        "email": profile.email,
        "full_name": profile.full_name,
        "last_seen_at": last_seen_at,
    }


@app.get("/api/models", response_model=List[str])
def list_models():
    return sorted(p.name for p in MODELS_DIR.glob("*.pt"))


@app.get("/api/samples")
def list_samples():
    samples = []
    for p in sorted(SAMPLES_DIR.iterdir()):
        if p.is_file() and p.suffix.lower() in ALLOWED_VIDEO_EXTENSIONS:
            samples.append(
                {
                    "name": p.name,
                    "size_mb": round(p.stat().st_size / (1024 * 1024), 2),
                }
            )
    return samples


@app.post("/api/detect/upload")
async def stage_video_upload(
    file: UploadFile = File(...),
    user_id: str = Depends(require_user),
):
    """Stage an uploaded video and return a job_id for immediate WebSocket streaming."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="No video filename provided.")

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{ext}'. Allowed: {sorted(ALLOWED_VIDEO_EXTENSIONS)}",
        )

    job_id = uuid.uuid4().hex[:12]
    safe_name = Path(file.filename).name
    upload_path = UPLOADS_DIR / f"{job_id}_{safe_name}"

    try:
        with upload_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    finally:
        await file.close()

    with _pending_lock:
        _pending_jobs[job_id] = {
            "source_path": upload_path,
            "filename": safe_name,
            "user_id": user_id,
        }

    await run_in_threadpool(
        _try_log_activity,
        user_id,
        "video_upload",
        {"job_id": job_id, "filename": safe_name},
    )
    return {"job_id": job_id, "filename": safe_name}


@app.post("/api/detect/sample-init/{sample_name}")
def stage_sample_video(
    sample_name: str,
    user_id: str = Depends(require_user),
):
    """Stage a built-in sample video for immediate WebSocket streaming."""
    sample_path = (SAMPLES_DIR / Path(sample_name).name).resolve()
    if not sample_path.exists() or sample_path.parent != SAMPLES_DIR.resolve():
        raise HTTPException(status_code=404, detail=f"Sample video '{sample_name}' not found.")

    job_id = uuid.uuid4().hex[:12]
    with _pending_lock:
        _pending_jobs[job_id] = {
            "source_path": sample_path,
            "filename": sample_path.name,
            "user_id": user_id,
        }

    return {"job_id": job_id, "filename": sample_path.name}


@app.websocket("/ws/detect/video/{job_id}")
async def ws_detect_video(websocket: WebSocket, job_id: str):
    """Stream live YOLO11 bounded-box frames and instant alerts over WebSocket."""
    await websocket.accept()

    user_id = await authenticate_websocket(websocket)
    if user_id is None:
        return

    with _pending_lock:
        pending_job = _pending_jobs.get(job_id)
        job = (
            _pending_jobs.pop(job_id)
            if pending_job is not None and pending_job.get("user_id") == user_id
            else None
        )

    if not job:
        await websocket.send_json(
            {"type": "error", "detail": "Job not found or not owned by this user."}
        )
        await websocket.close(code=4403)
        return

    settings = await run_in_threadpool(_get_settings_for_user, user_id)
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue(maxsize=32)

    def on_frame(payload: Dict[str, Any]) -> None:
        # Drop oldest frame if consumer is slower than producer to keep latency <1s
        def _put() -> None:
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            queue.put_nowait(payload)

        loop.call_soon_threadsafe(_put)

    def enqueue_final(payload: Dict[str, Any]) -> None:
        if queue.full():
            queue.get_nowait()
        queue.put_nowait(payload)

    async def worker() -> None:
        try:
            record = await run_in_threadpool(
                _run_detection_job,
                source_path=job["source_path"],
                original_filename=job["filename"],
                model_name=settings.model_name,
                fire_confidence=settings.fire_confidence,
                smoke_confidence=settings.smoke_confidence,
                iou_threshold=settings.iou_threshold,
                user_id=user_id,
                job_id=job_id,
                on_frame=on_frame,
            )
            enqueue_final({"type": "complete", "record": record.model_dump()})
        except Exception as exc:
            logger.exception("WebSocket video detection failed")
            enqueue_final({"type": "error", "detail": str(exc)})

    task = asyncio.create_task(worker())
    _detection_tasks.add(task)
    task.add_done_callback(_detection_tasks.discard)

    try:
        while True:
            msg = await queue.get()
            await websocket.send_json(msg)
            if msg.get("type") in ("complete", "error"):
                break
    except WebSocketDisconnect:
        logger.info("Client disconnected from /ws/detect/video/%s", job_id)
    finally:
        try:
            await websocket.close()
        except Exception:
            pass


@app.websocket("/ws/detect/live")
async def ws_detect_live(websocket: WebSocket):
    """Ultra-low-latency live camera frame detection over WebSocket (<200ms)."""
    await websocket.accept()
    user_id = await authenticate_websocket(websocket)
    if user_id is None:
        return

    location_label = (websocket.query_params.get("location_label") or "").strip() or None
    if location_label is not None and len(location_label) > 120:
        await websocket.send_json(
            {"type": "error", "detail": "Camera location must be 120 characters or fewer."}
        )
        await websocket.close(code=4400)
        return

    settings = await run_in_threadpool(_get_settings_for_user, user_id)
    tracker = LiveIncidentTracker(location_label)
    receive_task = asyncio.create_task(websocket.receive())

    try:
        while True:
            now = datetime.now(timezone.utc)
            timeout = tracker.seconds_until_timeout(now)
            completed, _ = await asyncio.wait({receive_task}, timeout=timeout)
            if not completed:
                closed = tracker.close_after_timeout(datetime.now(timezone.utc))
                if closed is not None:
                    await _persist_closed_incident(user_id, closed)
                continue

            message = receive_task.result()
            if message.get("type") == "websocket.disconnect":
                break
            receive_task = asyncio.create_task(websocket.receive())

            jpeg_bytes: Optional[bytes] = message.get("bytes")
            if jpeg_bytes is None and message.get("text"):
                text_data = message["text"]
                if text_data.startswith("data:image"):
                    text_data = text_data.split(",", 1)[1]
                jpeg_bytes = base64.b64decode(text_data)

            if not jpeg_bytes:
                continue

            # Use nano model for ultra-low-latency live camera stream when available
            live_model = (
                "best_nano_111.pt"
                if (MODELS_DIR / "best_nano_111.pt").exists()
                else settings.model_name
            )
            result = await run_in_threadpool(
                detector.process_live_fast,
                jpeg_bytes,
                live_model,
                settings.fire_confidence,
                settings.smoke_confidence,
                settings.iou_threshold,
            )

            for event, incident in tracker.process_frame(
                datetime.now(timezone.utc),
                result,
            ):
                if event == "open":
                    await _persist_open_incident(user_id, incident)
                else:
                    await _persist_closed_incident(user_id, incident)
            await websocket.send_json(result)
    except WebSocketDisconnect:
        logger.info("Client disconnected from /ws/detect/live")
    except Exception as exc:
        logger.exception("Live WebSocket error")
        try:
            await websocket.send_json({"type": "error", "detail": str(exc)})
        except Exception:
            pass
    finally:
        if not receive_task.done():
            receive_task.cancel()
            with suppress(asyncio.CancelledError):
                await receive_task
        closed = tracker.close_on_disconnect(datetime.now(timezone.utc))
        if closed is not None:
            await _persist_closed_incident(user_id, closed)


@app.post("/api/detect/video", response_model=DetectionRecord)
async def detect_uploaded_video(
    file: UploadFile = File(...),
    fire_confidence: Optional[float] = Form(default=None),
    smoke_confidence: Optional[float] = Form(default=None),
    model_name: Optional[str] = Form(default=None),
    _user_id: str = Depends(require_user),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No video filename provided.")

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{ext}'. Allowed: {sorted(ALLOWED_VIDEO_EXTENSIONS)}",
        )

    settings = await run_in_threadpool(_get_settings_for_user, _user_id)
    chosen_model = model_name or settings.model_name
    chosen_fire_conf = fire_confidence if fire_confidence is not None else settings.fire_confidence
    chosen_smoke_conf = smoke_confidence if smoke_confidence is not None else settings.smoke_confidence

    upload_id = uuid.uuid4().hex[:12]
    safe_name = Path(file.filename).name
    upload_path = UPLOADS_DIR / f"{upload_id}_{safe_name}"

    try:
        with upload_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    finally:
        await file.close()

    await run_in_threadpool(
        _try_log_activity,
        _user_id,
        "video_upload",
        {"job_id": upload_id, "filename": safe_name},
    )

    try:
        record = await run_in_threadpool(
            _run_detection_job,
            upload_path,
            safe_name,
            chosen_model,
            chosen_fire_conf,
            chosen_smoke_conf,
            settings.iou_threshold,
            user_id=_user_id,
        )
        return record
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Video detection failed")
        raise HTTPException(status_code=500, detail=f"Detection failed: {exc}") from exc


@app.post("/api/detect/sample/{sample_name}", response_model=DetectionRecord)
async def detect_sample_video(
    sample_name: str,
    _user_id: str = Depends(require_user),
):
    sample_path = (SAMPLES_DIR / Path(sample_name).name).resolve()
    if not sample_path.exists() or sample_path.parent != SAMPLES_DIR.resolve():
        raise HTTPException(status_code=404, detail=f"Sample video '{sample_name}' not found.")

    settings = await run_in_threadpool(_get_settings_for_user, _user_id)
    try:
        record = await run_in_threadpool(
            _run_detection_job,
            sample_path,
            sample_path.name,
            settings.model_name,
            settings.fire_confidence,
            settings.smoke_confidence,
            settings.iou_threshold,
            user_id=_user_id,
        )
        return record
    except Exception as exc:
        logger.exception("Sample video detection failed")
        raise HTTPException(status_code=500, detail=f"Detection failed: {exc}") from exc


@app.get("/api/outputs/{filename}")
def get_output_video(filename: str):
    safe_path = (OUTPUTS_DIR / Path(filename).name).resolve()
    if not safe_path.exists() or safe_path.parent != OUTPUTS_DIR.resolve():
        raise HTTPException(status_code=404, detail="Output video not found.")
    return FileResponse(
        path=safe_path,
        media_type="video/mp4",
        filename=safe_path.name,
    )


@app.get("/api/history", response_model=List[DetectionRecord])
async def get_history(_user_id: str = Depends(require_user)):
    try:
        return await run_in_threadpool(_list_history_for_user, _user_id)
    except Exception as exc:
        logger.exception("Could not load detection history.")
        raise HTTPException(
            status_code=503,
            detail="Detection history storage is unavailable.",
        ) from exc


@app.get("/api/incidents", response_model=List[Dict[str, Any]])
async def get_live_incidents(_user_id: str = Depends(require_user)):
    if supabase_storage is None:
        raise HTTPException(
            status_code=503,
            detail="Live incident storage is not configured.",
        )
    try:
        return await run_in_threadpool(
            supabase_storage.list_live_incidents,
            _user_id,
        )
    except Exception as exc:
        logger.exception("Could not load live incidents.")
        raise HTTPException(
            status_code=503,
            detail="Live incident storage is unavailable.",
        ) from exc


@app.get("/api/history/{job_id}", response_model=DetectionRecord)
async def get_history_detail(job_id: str, _user_id: str = Depends(require_user)):
    try:
        item = await run_in_threadpool(
            _get_history_item_for_user,
            _user_id,
            job_id,
        )
    except Exception as exc:
        logger.exception("Could not load detection history item.")
        raise HTTPException(
            status_code=503,
            detail="Detection history storage is unavailable.",
        ) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Detection record not found.")
    return item


@app.delete("/api/history/{job_id}")
async def delete_history_item(job_id: str, _user_id: str = Depends(require_user)):
    try:
        removed = await run_in_threadpool(
            _delete_history_item_for_user,
            _user_id,
            job_id,
        )
    except Exception as exc:
        logger.exception("Could not delete detection history item.")
        raise HTTPException(
            status_code=503,
            detail="Detection history storage is unavailable.",
        ) from exc
    if not removed:
        raise HTTPException(status_code=404, detail="Detection record not found.")
    await run_in_threadpool(
        _try_log_activity,
        _user_id,
        "history_delete",
        {"job_id": job_id},
    )
    output_name = Path(removed.video_url).name
    output_file = OUTPUTS_DIR / output_name
    if output_file.exists():
        output_file.unlink(missing_ok=True)
    return {"deleted": job_id}


@app.get("/api/settings", response_model=DetectionSettings)
async def get_settings(_user_id: str = Depends(require_user)):
    try:
        return await run_in_threadpool(_get_settings_for_user, _user_id)
    except Exception as exc:
        logger.exception("Could not load detection settings.")
        raise HTTPException(
            status_code=503,
            detail="Detection settings storage is unavailable.",
        ) from exc


@app.put("/api/settings", response_model=DetectionSettings)
async def update_settings(
    payload: DetectionSettings,
    _user_id: str = Depends(require_user),
):
    if not (MODELS_DIR / payload.model_name).exists():
        raise HTTPException(status_code=400, detail=f"Unknown model: {payload.model_name}")
    try:
        settings = await run_in_threadpool(
            _update_settings_for_user,
            _user_id,
            payload,
        )
    except Exception as exc:
        logger.exception("Could not save detection settings.")
        raise HTTPException(
            status_code=503,
            detail="Detection settings storage is unavailable.",
        ) from exc
    await run_in_threadpool(
        _try_log_activity,
        _user_id,
        "settings_update",
        payload.model_dump(),
    )
    return settings
