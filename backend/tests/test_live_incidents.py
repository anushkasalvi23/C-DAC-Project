import unittest
from datetime import datetime, timedelta, timezone

from app.live_incidents import LiveIncidentTracker


def frame(fire: bool, area: float = 0.0, smoke: bool = False) -> dict:
    return {
        "fire_detected": fire,
        "smoke_detected": smoke,
        "max_fire_confidence": 0.8 if fire else 0.0,
        "max_smoke_confidence": 0.7 if smoke else 0.0,
        "peak_fire_area_ratio": area,
    }


class LiveIncidentTrackerTests(unittest.TestCase):
    def test_incident_opens_only_after_three_consecutive_detection_frames(self) -> None:
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        tracker = LiveIncidentTracker("North gate")

        self.assertEqual(tracker.process_frame(start, frame(True)), [])
        self.assertEqual(tracker.process_frame(start + timedelta(seconds=1), frame(False)), [])
        self.assertEqual(tracker.process_frame(start + timedelta(seconds=2), frame(True)), [])
        self.assertEqual(tracker.process_frame(start + timedelta(seconds=3), frame(True)), [])
        events = tracker.process_frame(start + timedelta(seconds=4), frame(True))

        self.assertEqual([event for event, _ in events], ["open"])
        incident = events[0][1]
        self.assertEqual(incident.total_frames, 3)
        self.assertEqual(incident.started_at, start + timedelta(seconds=2))
        self.assertEqual(incident.location_label, "North gate")

    def test_smoke_frames_also_open_an_incident(self) -> None:
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        tracker = LiveIncidentTracker(None)
        for offset in range(3):
            events = tracker.process_frame(
                start + timedelta(seconds=offset),
                frame(False, smoke=True),
            )

        self.assertEqual([event for event, _ in events], ["open"])
        self.assertTrue(events[0][1].smoke_detected)

    def test_incident_updates_peak_and_closes_after_five_clear_seconds(self) -> None:
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        tracker = LiveIncidentTracker(None)
        for offset in range(3):
            events = tracker.process_frame(
                start + timedelta(seconds=offset),
                frame(True, 0.1),
            )
        self.assertEqual([event for event, _ in events], ["open"])

        last_detection = start + timedelta(seconds=4)
        tracker.process_frame(last_detection, frame(True, 0.6))
        tracker.process_frame(last_detection + timedelta(seconds=4.9), frame(False))
        self.assertEqual(tracker.active.peak_fire_area_ratio, 0.6)
        self.assertIsNone(
            tracker.close_after_timeout(last_detection + timedelta(seconds=4.99))
        )
        closed = tracker.close_after_timeout(last_detection + timedelta(seconds=5))
        self.assertIsNotNone(closed)
        self.assertEqual(closed.ended_at, last_detection + timedelta(seconds=5))

    def test_disconnect_closes_an_open_incident(self) -> None:
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        tracker = LiveIncidentTracker(None)
        for offset in range(3):
            tracker.process_frame(start + timedelta(seconds=offset), frame(True))

        ended_at = start + timedelta(seconds=3)
        incident = tracker.close_on_disconnect(ended_at)

        self.assertIsNotNone(incident)
        self.assertEqual(incident.ended_at, ended_at)
        self.assertIsNone(tracker.active)


if __name__ == "__main__":
    unittest.main()
