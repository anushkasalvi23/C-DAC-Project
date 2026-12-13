import base64
import logging
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import cv2
import cvzone
import numpy as np
from ultralytics import YOLO

from .config import MODELS_DIR
from .severity import compute_severity
from .storage import DetectionSummary

logger = logging.getLogger(__name__)


class FireSmokeDetector:
    """YOLO11-based fire and smoke detector supporting live WebSocket streaming."""

    CLASS_COLORS: Dict[str, Tuple[int, int, int]] = {
        "fire": (0, 0, 255),      # Red (BGR)
        "smoke": (160, 160, 160), # Gray (BGR)
    }

    def __init__(self, target_height: int = 480) -> None:
        self.target_height = target_height
        self._models: Dict[str, YOLO] = {}
        self._lock = threading.Lock()

    def get_model(self, model_name: str) -> YOLO:
        model_path = MODELS_DIR / model_name
        if not model_path.exists():
            raise FileNotFoundError(f"Model file not found: {model_path}")

        with self._lock:
            if model_name not in self._models:
                logger.info("Loading YOLO11 model: %s", model_path)
                self._models[model_name] = YOLO(str(model_path))
            return self._models[model_name]

    def _resize_frame_even(self, frame: np.ndarray) -> np.ndarray:
        """Resize frame maintaining aspect ratio with even width/height for H.264."""
        height, width = frame.shape[:2]
        if height <= 0 or width <= 0:
            return frame
        aspect_ratio = width / height
        new_height = self.target_height if self.target_height % 2 == 0 else self.target_height - 1
        new_width = int(round(new_height * aspect_ratio))
        if new_width % 2 != 0:
            new_width += 1
        return cv2.resize(frame, (max(2, new_width), max(2, new_height)))

    def _draw_detection(
        self,
        frame: np.ndarray,
        box: np.ndarray,
        class_name: str,
        confidence: float,
    ) -> None:
        x1, y1, x2, y2 = [int(v) for v in box]
        color = self.CLASS_COLORS.get(class_name.lower(), (0, 255, 0))
        text = f"{class_name.upper()} {confidence:.0%}"

        label_height = 28
        text_y = y2 + label_height if y1 < label_height else y1 - 6

        overlay = frame.copy()
        cv2.rectangle(overlay, (x1, y1), (x2, y2), color, -1)
        cv2.addWeighted(overlay, 0.16, frame, 0.84, 0, frame)
        cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)

        cvzone.putTextRect(
            frame,
            text,
            (max(0, x1), max(22, text_y)),
            scale=0.95,
            thickness=2,
            colorR=color,
            colorT=(255, 255, 255),
            font=cv2.FONT_HERSHEY_SIMPLEX,
            offset=5,
            border=1,
            colorB=(0, 0, 0),
        )

    @staticmethod
    def _draw_status_bar(
        frame: np.ndarray,
        frame_fire: bool,
        frame_smoke: bool,
        inference_ms: float,
    ) -> None:
        height, width = frame.shape[:2]
        bar_h = 34
        roi = frame[height - bar_h : height, 0:width]
        dark = np.zeros_like(roi)
        cv2.addWeighted(roi, 0.35, dark, 0.65, 0, roi)

        if frame_fire and frame_smoke:
            status_text = "ALERT: FIRE & SMOKE"
            status_color = (0, 70, 255)
        elif frame_fire:
            status_text = "ALERT: FIRE DETECTED"
            status_color = (0, 0, 255)
        elif frame_smoke:
            status_text = "CAUTION: SMOKE DETECTED"
            status_color = (0, 190, 255)
        else:
            status_text = "MONITORING: CLEAR"
            status_color = (80, 220, 120)

        cv2.putText(
            frame,
            status_text,
            (10, height - 11),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            status_color,
            2,
        )

        perf_text = f"{inference_ms:.0f} ms"
        text_size = cv2.getTextSize(perf_text, cv2.FONT_HERSHEY_SIMPLEX, 0.48, 1)[0]
        cv2.putText(
            frame,
            perf_text,
            (max(10, width - text_size[0] - 10), height - 11),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            (220, 220, 220),
            1,
        )

    @staticmethod
    def encode_jpeg_base64(frame: np.ndarray, quality: int = 75) -> str:
        ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
        if not ok:
            return ""
        return base64.b64encode(buf.tobytes()).decode("ascii")

    @staticmethod
    def build_alert_message(fire_detected: bool, smoke_detected: bool) -> str:
        if fire_detected and smoke_detected:
            return "Warning! Fire and smoke detected. Immediate attention required."
        if fire_detected:
            return "Warning! Fire detected. Please check immediately."
        if smoke_detected:
            return "Caution! Smoke detected. Please inspect the area."
        return "All clear. No fire or smoke detected."

    @staticmethod
    def _transcode_h264(raw_path: Path, final_path: Path) -> None:
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            raw_path.replace(final_path)
            return

        cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(raw_path),
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "ultrafast",
            "-crf",
            "24",
            "-movflags",
            "+faststart",
            str(final_path),
        ]
        try:
            proc = subprocess.run(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                check=False,
                timeout=180,
            )
            if proc.returncode == 0 and final_path.exists() and final_path.stat().st_size > 0:
                raw_path.unlink(missing_ok=True)
                return
            logger.warning("ffmpeg transcoding failed (code %s), keeping raw mp4", proc.returncode)
        except Exception as exc:
            logger.warning("ffmpeg transcoding error (%s), keeping raw mp4", exc)

        raw_path.replace(final_path)

    def _infer_frame(
        self,
        model: YOLO,
        names: Dict[int, str],
        frame: np.ndarray,
        fire_confidence: float,
        smoke_confidence: float,
        iou_threshold: float,
    ) -> Tuple[np.ndarray, bool, bool, float, float, int, float]:
        t0 = time.perf_counter()
        resized = self._resize_frame_even(frame)
        min_conf = min(fire_confidence, smoke_confidence)

        results = model.predict(
            resized,
            iou=iou_threshold,
            conf=min_conf,
            imgsz=640,
            verbose=False,
        )

        frame_fire = False
        frame_smoke = False
        max_fire = 0.0
        max_smoke = 0.0
        box_count = 0
        fire_boxes: List[np.ndarray] = []

        if results and len(results[0].boxes) > 0:
            boxes = results[0].boxes.xyxy.cpu().numpy()
            class_ids = results[0].boxes.cls.cpu().numpy().astype(int)
            confidences = results[0].boxes.conf.cpu().numpy()

            order = np.argsort(-confidences)
            for idx in order:
                box = boxes[idx]
                cls_id = int(class_ids[idx])
                conf = float(confidences[idx])
                cls_name = str(names.get(cls_id, cls_id)).lower()

                if cls_name == "fire" and conf >= fire_confidence:
                    frame_fire = True
                    box_count += 1
                    max_fire = max(max_fire, conf)
                    fire_boxes.append(box)
                    self._draw_detection(resized, box, "fire", conf)
                elif cls_name == "smoke" and conf >= smoke_confidence:
                    frame_smoke = True
                    box_count += 1
                    max_smoke = max(max_smoke, conf)
                    self._draw_detection(resized, box, "smoke", conf)

        inference_ms = (time.perf_counter() - t0) * 1000.0
        self._draw_status_bar(resized, frame_fire, frame_smoke, inference_ms)
        fire_area_ratio = self._fire_area_ratio(resized.shape, fire_boxes)
        return resized, frame_fire, frame_smoke, max_fire, max_smoke, box_count, fire_area_ratio

    @staticmethod
    def _fire_area_ratio(
        frame_shape: Tuple[int, ...],
        fire_boxes: List[np.ndarray],
    ) -> float:
        height, width = frame_shape[:2]
        if height <= 0 or width <= 0 or not fire_boxes:
            return 0.0

        mask = np.zeros((height, width), dtype=np.uint8)
        for box in fire_boxes:
            x1, y1, x2, y2 = box
            left = max(0, min(width, int(np.floor(x1))))
            top = max(0, min(height, int(np.floor(y1))))
            right = max(0, min(width, int(np.ceil(x2))))
            bottom = max(0, min(height, int(np.ceil(y2))))
            if right > left and bottom > top:
                mask[top:bottom, left:right] = 1

        return float(np.count_nonzero(mask) / (height * width))

    @staticmethod
    def _single_frame_severity(
        fire_area_ratio: float,
        fire: bool,
        smoke: bool,
        max_fire_confidence: float,
        max_smoke_confidence: float,
    ) -> Tuple[float, str]:
        return compute_severity(
            peak_fire_area_ratio=fire_area_ratio,
            fire_frame_ratio=1.0 if fire else 0.0,
            max_fire_confidence=max_fire_confidence,
            smoke_frame_ratio=1.0 if smoke else 0.0,
            max_smoke_confidence=max_smoke_confidence,
        )

    def process_live_fast(
        self,
        jpeg_bytes: bytes,
        model_name: str,
        fire_confidence: float = 0.25,
        smoke_confidence: float = 0.25,
        iou_threshold: float = 0.25,
    ) -> Dict[str, Any]:
        """Ultra-low-latency live inference returning normalized bounding boxes (no JPEG re-encode)."""
        arr = np.frombuffer(jpeg_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Invalid JPEG frame")

        h, w = frame.shape[:2]
        model = self.get_model(model_name)
        names = model.model.names
        min_conf = min(fire_confidence, smoke_confidence)

        t0 = time.perf_counter()
        results = model.predict(
            frame,
            iou=iou_threshold,
            conf=min_conf,
            imgsz=416,
            verbose=False,
        )

        boxes_out = []
        fire = False
        smoke = False
        max_fire = 0.0
        max_smoke = 0.0
        fire_boxes: List[np.ndarray] = []

        if results and len(results[0].boxes) > 0:
            xyxy = results[0].boxes.xyxy.cpu().numpy()
            class_ids = results[0].boxes.cls.cpu().numpy().astype(int)
            confidences = results[0].boxes.conf.cpu().numpy()

            for box, cls_id, conf in zip(xyxy, class_ids, confidences):
                conf_f = float(conf)
                cls_name = str(names.get(int(cls_id), cls_id)).lower()
                if cls_name == "fire" and conf_f >= fire_confidence:
                    fire = True
                    max_fire = max(max_fire, conf_f)
                    fire_boxes.append(box)
                elif cls_name == "smoke" and conf_f >= smoke_confidence:
                    smoke = True
                    max_smoke = max(max_smoke, conf_f)
                else:
                    continue

                boxes_out.append(
                    {
                        "x1": round(float(box[0]) / w, 4),
                        "y1": round(float(box[1]) / h, 4),
                        "x2": round(float(box[2]) / w, 4),
                        "y2": round(float(box[3]) / h, 4),
                        "label": cls_name,
                        "conf": round(conf_f, 3),
                    }
                )

        fire_area_ratio = self._fire_area_ratio(frame.shape, fire_boxes)
        severity_score, severity_level = self._single_frame_severity(
            fire_area_ratio, fire, smoke, max_fire, max_smoke
        )
        total_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        return {
            "type": "live_boxes",
            "fire_detected": fire,
            "smoke_detected": smoke,
            "alert_triggered": fire or smoke,
            "alert_message": self.build_alert_message(fire, smoke),
            "max_fire_confidence": round(max_fire, 4),
            "max_smoke_confidence": round(max_smoke, 4),
            "peak_fire_area_ratio": round(fire_area_ratio, 4),
            "severity_score": severity_score,
            "severity_level": severity_level,
            "boxes": boxes_out,
            "inference_ms": total_ms,
        }

    def process_live_jpeg(
        self,
        jpeg_bytes: bytes,
        model_name: str,
        fire_confidence: float = 0.45,
        smoke_confidence: float = 0.55,
        iou_threshold: float = 0.25,
    ) -> Dict[str, Any]:
        """Fast single-frame inference for live WebSocket camera streams (<200ms)."""
        arr = np.frombuffer(jpeg_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Invalid JPEG frame")

        model = self.get_model(model_name)
        names = model.model.names
        t0 = time.perf_counter()
        annotated, fire, smoke, max_fire, max_smoke, box_count, fire_area_ratio = self._infer_frame(
            model, names, frame, fire_confidence, smoke_confidence, iou_threshold
        )
        severity_score, severity_level = self._single_frame_severity(
            fire_area_ratio, fire, smoke, max_fire, max_smoke
        )
        total_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        encoded = self.encode_jpeg_base64(annotated, quality=72)

        return {
            "type": "frame",
            "fire_detected": fire,
            "smoke_detected": smoke,
            "alert_triggered": fire or smoke,
            "alert_message": self.build_alert_message(fire, smoke),
            "max_fire_confidence": round(max_fire, 4),
            "max_smoke_confidence": round(max_smoke, 4),
            "peak_fire_area_ratio": round(fire_area_ratio, 4),
            "severity_score": severity_score,
            "severity_level": severity_level,
            "box_count": box_count,
            "inference_ms": total_ms,
            "image": encoded,
        }

    def process_video(
        self,
        input_path: Path,
        output_path: Path,
        model_name: str,
        fire_confidence: float = 0.45,
        smoke_confidence: float = 0.55,
        iou_threshold: float = 0.25,
        on_frame: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> Tuple[bool, bool, str, DetectionSummary]:
        model = self.get_model(model_name)
        names = model.model.names

        cap = cv2.VideoCapture(str(input_path))
        if not cap.isOpened():
            raise ValueError(f"Unable to open video file: {input_path.name}")

        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if fps <= 0 or fps > 120:
            fps = 24.0
        estimated_total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

        # Sample ~6 FPS for fast <1-2s live alert response while preserving smooth playback
        stride = max(1, int(round(fps / 6.0)))
        out_fps = fps / stride

        raw_output = output_path.with_suffix(".raw.mp4")
        writer: Optional[cv2.VideoWriter] = None

        raw_frame_idx = 0
        processed_frames = 0
        fire_frames = 0
        smoke_frames = 0
        max_fire_conf = 0.0
        max_smoke_conf = 0.0
        first_fire_sec: Optional[float] = None
        first_smoke_sec: Optional[float] = None
        total_detections = 0
        peak_fire_area_ratio = 0.0

        try:
            while True:
                ret, frame = cap.read()
                if not ret:
                    break

                if raw_frame_idx % stride != 0:
                    raw_frame_idx += 1
                    continue

                raw_frame_idx += 1
                processed_frames += 1

                t0 = time.perf_counter()
                annotated, frame_fire, frame_smoke, f_conf, s_conf, box_count, fire_area_ratio = self._infer_frame(
                    model, names, frame, fire_confidence, smoke_confidence, iou_threshold
                )
                frame_ms = round((time.perf_counter() - t0) * 1000.0, 1)

                if writer is None:
                    h, w = annotated.shape[:2]
                    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
                    writer = cv2.VideoWriter(str(raw_output), fourcc, out_fps, (w, h))
                    if not writer.isOpened():
                        raise RuntimeError("Failed to initialize VideoWriter for output video")

                if frame_fire:
                    fire_frames += 1
                    max_fire_conf = max(max_fire_conf, f_conf)
                    peak_fire_area_ratio = max(peak_fire_area_ratio, fire_area_ratio)
                    if first_fire_sec is None:
                        first_fire_sec = round((raw_frame_idx - 1) / fps, 2)
                if frame_smoke:
                    smoke_frames += 1
                    max_smoke_conf = max(max_smoke_conf, s_conf)
                    if first_smoke_sec is None:
                        first_smoke_sec = round((raw_frame_idx - 1) / fps, 2)
                total_detections += box_count

                writer.write(annotated)

                if on_frame is not None:
                    encoded = self.encode_jpeg_base64(annotated, quality=70)
                    progress = (
                        min(0.99, raw_frame_idx / estimated_total)
                        if estimated_total > 0
                        else 0.0
                    )
                    on_frame(
                        {
                            "type": "frame",
                            "frame_index": processed_frames,
                            "progress": round(progress, 3),
                            "fire_detected": fire_frames > 0,
                            "smoke_detected": smoke_frames > 0,
                            "frame_fire": frame_fire,
                            "frame_smoke": frame_smoke,
                            "alert_triggered": (fire_frames > 0) or (smoke_frames > 0),
                            "alert_message": self.build_alert_message(
                                fire_frames > 0, smoke_frames > 0
                            ),
                            "fire_frames": fire_frames,
                            "smoke_frames": smoke_frames,
                            "max_fire_confidence": round(max_fire_conf, 4),
                            "max_smoke_confidence": round(max_smoke_conf, 4),
                            "peak_fire_area_ratio": round(peak_fire_area_ratio, 4),
                            "inference_ms": frame_ms,
                            "image": encoded,
                        }
                    )
        finally:
            cap.release()
            if writer is not None:
                writer.release()

        if processed_frames == 0 or not raw_output.exists():
            raise ValueError("Uploaded video contained no readable frames.")

        self._transcode_h264(raw_output, output_path)

        fire_detected = fire_frames > 0
        smoke_detected = smoke_frames > 0
        alert_message = self.build_alert_message(fire_detected, smoke_detected)
        duration_sec = round(raw_frame_idx / fps, 2)

        summary = DetectionSummary(
            total_frames=processed_frames,
            fps=round(out_fps, 2),
            duration_sec=duration_sec,
            fire_frames=fire_frames,
            smoke_frames=smoke_frames,
            max_fire_confidence=round(max_fire_conf, 4),
            max_smoke_confidence=round(max_smoke_conf, 4),
            first_fire_sec=first_fire_sec,
            first_smoke_sec=first_smoke_sec,
            total_detections=total_detections,
            peak_fire_area_ratio=round(peak_fire_area_ratio, 4),
        )

        return fire_detected, smoke_detected, alert_message, summary
