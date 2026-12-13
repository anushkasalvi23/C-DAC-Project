import unittest
from pathlib import Path
from unittest.mock import patch

from app.main import _run_detection_job
from app.storage import DetectionSummary


class DetectionPersistenceTests(unittest.TestCase):
    def test_history_write_failure_does_not_discard_detection_result(self) -> None:
        summary = DetectionSummary(
            total_frames=2,
            fps=6.0,
            duration_sec=1.0,
            fire_frames=1,
            smoke_frames=0,
            max_fire_confidence=0.9,
            max_smoke_confidence=0.0,
            total_detections=1,
            peak_fire_area_ratio=0.2,
        )
        with patch(
            "app.main.detector.process_video",
            return_value=(True, False, "fire", summary),
        ), patch(
            "app.main._add_history_item_for_user",
            side_effect=RuntimeError("database unavailable"),
        ), patch("app.main._try_log_activity"), self.assertLogs(
            "app.main", level="ERROR"
        ):
            record = _run_detection_job(
                source_path=Path("input.mp4"),
                original_filename="input.mp4",
                model_name="model.pt",
                fire_confidence=0.2,
                smoke_confidence=0.2,
                iou_threshold=0.25,
                user_id="user-1",
            )

        self.assertTrue(record.fire_detected)
        self.assertTrue(record.alert_triggered)


if __name__ == "__main__":
    unittest.main()
