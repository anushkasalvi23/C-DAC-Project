import unittest

from app.severity import compute_severity


class ComputeSeverityTests(unittest.TestCase):
    def test_no_fire_or_smoke_is_none(self) -> None:
        self.assertEqual(compute_severity(0.0, 0.0, 0.0, 0.0, 0.0), (0.0, "NONE"))

    def test_smoke_only_is_capped_below_high(self) -> None:
        self.assertEqual(
            compute_severity(0.0, 0.0, 0.0, 0.5, 0.8),
            (54.0, "MEDIUM"),
        )

    def test_high_fire_activity_is_critical(self) -> None:
        self.assertEqual(
            compute_severity(0.25, 1.0, 1.0, 1.0, 1.0),
            (100.0, "CRITICAL"),
        )


if __name__ == "__main__":
    unittest.main()
