import asyncio
import base64
import logging
import shutil
import threading
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .config import (
    ALLOWED_VIDEO_EXTENSIONS,
    MODELS_DIR,
    OUTPUTS_DIR,
    SAMPLES_DIR,
    UPLOADS_DIR,
    ensure_directories,
)
from .detector import FireSmokeDetector
from .storage import DetectionRecord, DetectionSettings, JsonStorage

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

storage = JsonStorage()
detector = FireSmokeDetector()

# Pending jobs staged for WebSocket streaming
_pending_jobs: Dict[str, Dict[str, Any]] = {}
_pending_lock = threading.Lock()


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_directories()
    settings = storage.get_settings()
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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _run_detection_job(
    source_path: Path,
    original_filename: str,
    model_name: str,
    fire_confidence: float,
    smoke_confidence: float,
    iou_threshold: float,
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
    )
    storage.add_history_item(record)
    return record


@app.get("/api/health")
def health_check():
    settings = storage.get_settings()
    models = sorted(p.name for p in MODELS_DIR.glob("*.pt"))
    return {
        "status": "ok",
        "active_model": settings.model_name,
        "available_models": models,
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
async def stage_video_upload(file: UploadFile = File(...)):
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
        }

    return {"job_id": job_id, "filename": safe_name}


@app.post("/api/detect/sample-init/{sample_name}")
def stage_sample_video(sample_name: str):
    """Stage a built-in sample video for immediate WebSocket streaming."""
    sample_path = (SAMPLES_DIR / Path(sample_name).name).resolve()
    if not sample_path.exists() or sample_path.parent != SAMPLES_DIR.resolve():
        raise HTTPException(status_code=404, detail=f"Sample video '{sample_name}' not found.")

    job_id = uuid.uuid4().hex[:12]
    with _pending_lock:
        _pending_jobs[job_id] = {
            "source_path": sample_path,
            "filename": sample_path.name,
        }

    return {"job_id": job_id, "filename": sample_path.name}


@app.websocket("/ws/detect/video/{job_id}")
async def ws_detect_video(websocket: WebSocket, job_id: str):
    """Stream live YOLO11 bounded-box frames and instant alerts over WebSocket."""
    await websocket.accept()

    with _pending_lock:
        job = _pending_jobs.pop(job_id, None)

    if not job:
        await websocket.send_json({"type": "error", "detail": "Job not found or already started."})
        await websocket.close()
        return

    settings = storage.get_settings()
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

    def worker() -> None:
        try:
            record = _run_detection_job(
                source_path=job["source_path"],
                original_filename=job["filename"],
                model_name=settings.model_name,
                fire_confidence=settings.fire_confidence,
                smoke_confidence=settings.smoke_confidence,
                iou_threshold=settings.iou_threshold,
                job_id=job_id,
                on_frame=on_frame,
            )
            loop.call_soon_threadsafe(
                queue.put_nowait,
                {"type": "complete", "record": record.model_dump()},
            )
        except Exception as exc:
            logger.exception("WebSocket video detection failed")
            loop.call_soon_threadsafe(
                queue.put_nowait,
                {"type": "error", "detail": str(exc)},
            )

    threading.Thread(target=worker, daemon=True).start()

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
    settings = storage.get_settings()

    try:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break

            jpeg_bytes: Optional[bytes] = message.get("bytes")
            if jpeg_bytes is None and message.get("text"):
                text_data = message["text"]
                if text_data.startswith("data:image"):
                    text_data = text_data.split(",", 1)[1]
                jpeg_bytes = base64.b64decode(text_data)

            if not jpeg_bytes:
                continue

            # Use nano model for ultra-low-latency live camera stream when available
            settings = storage.get_settings()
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
            await websocket.send_json(result)
    except WebSocketDisconnect:
        logger.info("Client disconnected from /ws/detect/live")
    except Exception as exc:
        logger.exception("Live WebSocket error")
        try:
            await websocket.send_json({"type": "error", "detail": str(exc)})
        except Exception:
            pass


@app.post("/api/detect/video", response_model=DetectionRecord)
async def detect_uploaded_video(
    file: UploadFile = File(...),
    fire_confidence: Optional[float] = Form(default=None),
    smoke_confidence: Optional[float] = Form(default=None),
    model_name: Optional[str] = Form(default=None),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No video filename provided.")

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{ext}'. Allowed: {sorted(ALLOWED_VIDEO_EXTENSIONS)}",
        )

    settings = storage.get_settings()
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

    try:
        record = await run_in_threadpool(
            _run_detection_job,
            upload_path,
            safe_name,
            chosen_model,
            chosen_fire_conf,
            chosen_smoke_conf,
            settings.iou_threshold,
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
async def detect_sample_video(sample_name: str):
    sample_path = (SAMPLES_DIR / Path(sample_name).name).resolve()
    if not sample_path.exists() or sample_path.parent != SAMPLES_DIR.resolve():
        raise HTTPException(status_code=404, detail=f"Sample video '{sample_name}' not found.")

    settings = storage.get_settings()
    try:
        record = await run_in_threadpool(
            _run_detection_job,
            sample_path,
            sample_path.name,
            settings.model_name,
            settings.fire_confidence,
            settings.smoke_confidence,
            settings.iou_threshold,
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
def get_history():
    return storage.list_history()


@app.get("/api/history/{job_id}", response_model=DetectionRecord)
def get_history_detail(job_id: str):
    item = storage.get_history_item(job_id)
    if not item:
        raise HTTPException(status_code=404, detail="Detection record not found.")
    return item


@app.delete("/api/history/{job_id}")
def delete_history_item(job_id: str):
    removed = storage.delete_history_item(job_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Detection record not found.")
    output_name = Path(removed.video_url).name
    output_file = OUTPUTS_DIR / output_name
    if output_file.exists():
        output_file.unlink(missing_ok=True)
    return {"deleted": job_id}


@app.get("/api/settings", response_model=DetectionSettings)
def get_settings():
    return storage.get_settings()


@app.put("/api/settings", response_model=DetectionSettings)
def update_settings(payload: DetectionSettings):
    if not (MODELS_DIR / payload.model_name).exists():
        raise HTTPException(status_code=400, detail=f"Unknown model: {payload.model_name}")
    return storage.update_settings(payload)
