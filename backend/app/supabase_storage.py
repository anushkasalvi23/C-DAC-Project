from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .storage import DetectionRecord, DetectionSettings, DetectionSummary


class SupabaseStorage:
    """User-scoped persistence backed by Supabase Postgres."""

    def __init__(self, client: Any) -> None:
        self.client = client

    def get_settings(self, user_id: str) -> DetectionSettings:
        response = (
            self.client.table("user_settings")
            .select("*")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if not rows:
            return DetectionSettings()

        values = DetectionSettings().model_dump()
        for key in values:
            if rows[0].get(key) is not None:
                values[key] = rows[0][key]
        return DetectionSettings(**values)

    def update_settings(
        self,
        user_id: str,
        settings: DetectionSettings,
    ) -> DetectionSettings:
        values = settings.model_dump()
        values["user_id"] = user_id
        values["updated_at"] = datetime.now(timezone.utc).isoformat()
        self.client.table("user_settings").upsert(
            values,
            on_conflict="user_id",
        ).execute()
        return settings

    def list_history(self, user_id: str) -> List[DetectionRecord]:
        response = (
            self.client.table("detections")
            .select("*")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(100)
            .execute()
        )
        return [self._record_from_row(row) for row in response.data or []]

    def get_history_item(
        self,
        user_id: str,
        job_id: str,
    ) -> Optional[DetectionRecord]:
        response = (
            self.client.table("detections")
            .select("*")
            .eq("user_id", user_id)
            .eq("job_id", job_id)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        return self._record_from_row(rows[0]) if rows else None

    def add_history_item(self, user_id: str, record: DetectionRecord) -> None:
        self.client.table("detections").insert(
            self._record_to_row(user_id, record)
        ).execute()

    def delete_history_item(
        self,
        user_id: str,
        job_id: str,
    ) -> Optional[DetectionRecord]:
        response = (
            self.client.table("detections")
            .delete()
            .eq("user_id", user_id)
            .eq("job_id", job_id)
            .execute()
        )
        rows = response.data or []
        return self._record_from_row(rows[0]) if rows else None

    def log_activity(
        self,
        user_id: str,
        action: str,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.client.table("activity_logs").insert(
            {
                "user_id": user_id,
                "action": action,
                "details": details or {},
            }
        ).execute()

    def open_live_incident(self, user_id: str, values: Dict[str, Any]) -> str:
        response = self.client.table("live_incidents").insert(
            {**values, "user_id": user_id}
        ).execute()
        rows = response.data or []
        if not rows or not rows[0].get("id"):
            raise RuntimeError("Supabase did not return the new live incident id.")
        return str(rows[0]["id"])

    def close_live_incident(
        self,
        user_id: str,
        incident_id: str,
        values: Dict[str, Any],
    ) -> None:
        (
            self.client.table("live_incidents")
            .update(values)
            .eq("user_id", user_id)
            .eq("id", incident_id)
            .execute()
        )

    def list_live_incidents(self, user_id: str) -> List[Dict[str, Any]]:
        response = (
            self.client.table("live_incidents")
            .select("*")
            .eq("user_id", user_id)
            .order("started_at", desc=True)
            .limit(100)
            .execute()
        )
        return response.data or []

    @staticmethod
    def _record_to_row(user_id: str, record: DetectionRecord) -> Dict[str, Any]:
        summary = record.summary
        return {
            "job_id": record.job_id,
            "user_id": user_id,
            "filename": record.filename,
            "created_at": record.created_at,
            "model_name": record.model_name,
            "fire_detected": record.fire_detected,
            "smoke_detected": record.smoke_detected,
            "alert_triggered": record.alert_triggered,
            "alert_message": record.alert_message,
            "video_url": record.video_url,
            "total_frames": summary.total_frames,
            "fps": summary.fps,
            "duration_sec": summary.duration_sec,
            "fire_frames": summary.fire_frames,
            "smoke_frames": summary.smoke_frames,
            "max_fire_confidence": summary.max_fire_confidence,
            "max_smoke_confidence": summary.max_smoke_confidence,
            "first_fire_sec": summary.first_fire_sec,
            "first_smoke_sec": summary.first_smoke_sec,
            "total_detections": summary.total_detections,
            "peak_fire_area_ratio": summary.peak_fire_area_ratio,
            "severity_score": record.severity_score,
            "severity_level": record.severity_level,
        }

    @staticmethod
    def _record_from_row(row: Dict[str, Any]) -> DetectionRecord:
        summary = DetectionSummary(
            total_frames=row.get("total_frames") or 0,
            fps=row.get("fps") or 0.0,
            duration_sec=row.get("duration_sec") or 0.0,
            fire_frames=row.get("fire_frames") or 0,
            smoke_frames=row.get("smoke_frames") or 0,
            max_fire_confidence=row.get("max_fire_confidence") or 0.0,
            max_smoke_confidence=row.get("max_smoke_confidence") or 0.0,
            first_fire_sec=row.get("first_fire_sec"),
            first_smoke_sec=row.get("first_smoke_sec"),
            total_detections=row.get("total_detections") or 0,
            peak_fire_area_ratio=row.get("peak_fire_area_ratio") or 0.0,
        )
        return DetectionRecord(
            job_id=row.get("job_id") or "",
            filename=row.get("filename") or "",
            created_at=row.get("created_at") or "",
            model_name=row.get("model_name") or "",
            fire_detected=bool(row.get("fire_detected")),
            smoke_detected=bool(row.get("smoke_detected")),
            alert_triggered=bool(row.get("alert_triggered")),
            alert_message=row.get("alert_message") or "",
            video_url=row.get("video_url") or "",
            summary=summary,
            severity_score=row.get("severity_score") or 0.0,
            severity_level=row.get("severity_level") or "NONE",
        )
