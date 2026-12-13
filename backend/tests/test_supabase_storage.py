import unittest
from types import SimpleNamespace
from typing import Any, Dict, List, Optional, Tuple

from app.storage import DetectionRecord, DetectionSettings, DetectionSummary
from app.supabase_storage import SupabaseStorage


class FakeTable:
    def __init__(self, rows: Optional[List[Dict[str, Any]]] = None) -> None:
        self.response_data = rows or []
        self.filters: List[Tuple[str, Any]] = []
        self.inserted: Any = None
        self.upserted: Any = None
        self.updated: Any = None

    def select(self, *_: Any) -> "FakeTable":
        return self

    def eq(self, key: str, value: Any) -> "FakeTable":
        self.filters.append((key, value))
        return self

    def order(self, *_: Any, **__: Any) -> "FakeTable":
        return self

    def limit(self, *_: Any) -> "FakeTable":
        return self

    def delete(self) -> "FakeTable":
        return self

    def insert(self, payload: Any) -> "FakeTable":
        self.inserted = payload
        return self

    def upsert(self, payload: Any, **_: Any) -> "FakeTable":
        self.upserted = payload
        return self

    def update(self, payload: Any) -> "FakeTable":
        self.updated = payload
        return self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=self.response_data)


class FakeClient:
    def __init__(self, rows: Optional[List[Dict[str, Any]]] = None) -> None:
        self.table_instance = FakeTable(rows)
        self.table_name = ""

    def table(self, name: str) -> FakeTable:
        self.table_name = name
        return self.table_instance


def make_record() -> DetectionRecord:
    return DetectionRecord(
        job_id="job-1",
        filename="video.mp4",
        created_at="2026-01-01T00:00:00+00:00",
        model_name="model.pt",
        fire_detected=True,
        smoke_detected=False,
        alert_triggered=True,
        alert_message="fire",
        video_url="/api/outputs/job-1.mp4",
        summary=DetectionSummary(
            total_frames=10,
            fps=6.0,
            duration_sec=2.0,
            fire_frames=4,
            smoke_frames=0,
            max_fire_confidence=0.9,
            max_smoke_confidence=0.0,
            first_fire_sec=0.2,
            first_smoke_sec=None,
            total_detections=5,
            peak_fire_area_ratio=0.3,
        ),
        severity_score=80.0,
        severity_level="CRITICAL",
    )


class SupabaseStorageTests(unittest.TestCase):
    def test_record_maps_to_flat_columns_and_back(self) -> None:
        record = make_record()
        row = SupabaseStorage._record_to_row("user-1", record)

        self.assertEqual(row["user_id"], "user-1")
        self.assertEqual(row["peak_fire_area_ratio"], 0.3)
        self.assertNotIn("summary", row)
        restored = SupabaseStorage._record_from_row(row)
        self.assertEqual(restored.model_dump(), record.model_dump())

    def test_settings_default_when_user_has_no_row(self) -> None:
        client = FakeClient()
        settings = SupabaseStorage(client).get_settings("user-1")

        self.assertEqual(settings, DetectionSettings())
        self.assertEqual(client.table_name, "user_settings")
        self.assertIn(("user_id", "user-1"), client.table_instance.filters)

    def test_settings_update_upserts_for_the_current_user(self) -> None:
        client = FakeClient()
        settings = DetectionSettings(model_name="custom.pt")
        updated = SupabaseStorage(client).update_settings("user-2", settings)

        self.assertEqual(updated, settings)
        self.assertEqual(client.table_name, "user_settings")
        self.assertEqual(client.table_instance.upserted["user_id"], "user-2")
        self.assertEqual(client.table_instance.upserted["model_name"], "custom.pt")
        self.assertIn("updated_at", client.table_instance.upserted)

    def test_live_incident_writes_are_owner_scoped(self) -> None:
        client = FakeClient([{"id": "incident-1"}])
        storage = SupabaseStorage(client)
        incident_values = {
            "started_at": "2026-01-01T00:00:00+00:00",
            "ended_at": None,
            "fire_detected": True,
            "smoke_detected": False,
            "max_fire_confidence": 0.9,
            "max_smoke_confidence": 0.0,
            "peak_fire_area_ratio": 0.2,
            "severity_score": 80.0,
            "severity_level": "CRITICAL",
            "location_label": "North gate",
        }

        incident_id = storage.open_live_incident("user-1", incident_values)
        self.assertEqual(incident_id, "incident-1")
        self.assertEqual(client.table_name, "live_incidents")
        self.assertEqual(client.table_instance.inserted["user_id"], "user-1")

        storage.close_live_incident(
            "user-1",
            incident_id,
            {**incident_values, "ended_at": "2026-01-01T00:00:05+00:00"},
        )
        self.assertEqual(
            client.table_instance.filters,
            [("user_id", "user-1"), ("id", "incident-1")],
        )

    def test_live_incidents_are_listed_for_the_current_user(self) -> None:
        client = FakeClient([{"id": "incident-1", "user_id": "user-1"}])
        incidents = SupabaseStorage(client).list_live_incidents("user-1")

        self.assertEqual(incidents[0]["id"], "incident-1")
        self.assertEqual(client.table_name, "live_incidents")
        self.assertIn(("user_id", "user-1"), client.table_instance.filters)

    def test_delete_filters_by_owner_and_job(self) -> None:
        row = SupabaseStorage._record_to_row("user-1", make_record())
        client = FakeClient([row])
        deleted = SupabaseStorage(client).delete_history_item("user-1", "job-1")

        self.assertEqual(client.table_name, "detections")
        self.assertEqual(
            client.table_instance.filters,
            [("user_id", "user-1"), ("job_id", "job-1")],
        )
        self.assertEqual(deleted.job_id if deleted else None, "job-1")


if __name__ == "__main__":
    unittest.main()
