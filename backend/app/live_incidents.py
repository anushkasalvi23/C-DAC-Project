from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Dict, List, Literal, Optional, Tuple

from .severity import compute_severity

IncidentEvent = Tuple[Literal["open", "close"], "LiveIncident"]


@dataclass
class _Observation:
    timestamp: datetime
    fire_detected: bool
    smoke_detected: bool
    max_fire_confidence: float
    max_smoke_confidence: float
    peak_fire_area_ratio: float

    @property
    def detected(self) -> bool:
        return self.fire_detected or self.smoke_detected


@dataclass
class LiveIncident:
    started_at: datetime
    last_detection_at: datetime
    location_label: Optional[str]
    incident_id: Optional[str] = None
    ended_at: Optional[datetime] = None
    total_frames: int = 0
    fire_frames: int = 0
    smoke_frames: int = 0
    fire_detected: bool = False
    smoke_detected: bool = False
    max_fire_confidence: float = 0.0
    max_smoke_confidence: float = 0.0
    peak_fire_area_ratio: float = 0.0
    severity_score: float = 0.0
    severity_level: str = "NONE"


class LiveIncidentTracker:
    """Track one thresholded incident for a single live WebSocket connection."""

    REQUIRED_CONSECUTIVE_FRAMES = 3
    CLEAR_SECONDS = 5

    def __init__(self, location_label: Optional[str]) -> None:
        self.location_label = location_label
        self.active: Optional[LiveIncident] = None
        self._pending: List[_Observation] = []

    def process_frame(
        self,
        timestamp: datetime,
        frame: Dict[str, Any],
    ) -> List[IncidentEvent]:
        events: List[IncidentEvent] = []
        expired = self.close_after_timeout(timestamp)
        if expired is not None:
            events.append(("close", expired))

        observation = _Observation(
            timestamp=timestamp,
            fire_detected=bool(frame.get("fire_detected")),
            smoke_detected=bool(frame.get("smoke_detected")),
            max_fire_confidence=float(frame.get("max_fire_confidence") or 0.0),
            max_smoke_confidence=float(frame.get("max_smoke_confidence") or 0.0),
            peak_fire_area_ratio=float(frame.get("peak_fire_area_ratio") or 0.0),
        )

        if self.active is not None:
            self._accumulate(observation, self.active)
            return events

        if not observation.detected:
            self._pending.clear()
            return events

        self._pending.append(observation)
        if len(self._pending) == self.REQUIRED_CONSECUTIVE_FRAMES:
            incident = LiveIncident(
                started_at=self._pending[0].timestamp,
                last_detection_at=self._pending[-1].timestamp,
                location_label=self.location_label,
            )
            for pending_observation in self._pending:
                self._accumulate(pending_observation, incident)
            self.active = incident
            self._pending.clear()
            events.append(("open", incident))
        return events

    def close_after_timeout(self, timestamp: datetime) -> Optional[LiveIncident]:
        if self.active is None:
            return None
        deadline = self.active.last_detection_at + timedelta(seconds=self.CLEAR_SECONDS)
        if timestamp < deadline:
            return None
        return self._close(deadline)

    def close_on_disconnect(self, timestamp: datetime) -> Optional[LiveIncident]:
        self._pending.clear()
        if self.active is None:
            return None
        return self._close(timestamp)

    def seconds_until_timeout(self, timestamp: datetime) -> Optional[float]:
        if self.active is None:
            return None
        deadline = self.active.last_detection_at + timedelta(seconds=self.CLEAR_SECONDS)
        return max(0.0, (deadline - timestamp).total_seconds())

    def _close(self, ended_at: datetime) -> LiveIncident:
        incident = self.active
        if incident is None:
            raise RuntimeError("There is no active live incident to close.")
        incident.ended_at = ended_at
        self.active = None
        return incident

    @staticmethod
    def _accumulate(
        observation: _Observation,
        target: LiveIncident,
    ) -> None:
        target.total_frames += 1
        target.fire_frames += int(observation.fire_detected)
        target.smoke_frames += int(observation.smoke_detected)
        target.fire_detected = target.fire_detected or observation.fire_detected
        target.smoke_detected = target.smoke_detected or observation.smoke_detected
        target.max_fire_confidence = max(
            target.max_fire_confidence,
            observation.max_fire_confidence,
        )
        target.max_smoke_confidence = max(
            target.max_smoke_confidence,
            observation.max_smoke_confidence,
        )
        target.peak_fire_area_ratio = max(
            target.peak_fire_area_ratio,
            observation.peak_fire_area_ratio,
        )
        if observation.detected:
            target.last_detection_at = observation.timestamp
        target.severity_score, target.severity_level = compute_severity(
            peak_fire_area_ratio=target.peak_fire_area_ratio,
            fire_frame_ratio=target.fire_frames / target.total_frames,
            max_fire_confidence=target.max_fire_confidence,
            smoke_frame_ratio=target.smoke_frames / target.total_frames,
            max_smoke_confidence=target.max_smoke_confidence,
        )
