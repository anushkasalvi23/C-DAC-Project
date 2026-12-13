from typing import Tuple


def compute_severity(
    peak_fire_area_ratio: float,
    fire_frame_ratio: float,
    max_fire_confidence: float,
    smoke_frame_ratio: float,
    max_smoke_confidence: float,
) -> Tuple[float, str]:
    """Apply the project severity heuristic; it is not a fire safety standard."""
    fire_detected = max_fire_confidence > 0
    smoke_detected = max_smoke_confidence > 0

    if not fire_detected and not smoke_detected:
        return 0.0, "NONE"
    if not fire_detected:
        score = min(
            54.0,
            100.0
            * (
                0.6 * max_smoke_confidence
                + 0.4 * smoke_frame_ratio
            ),
        )
    else:
        score = 100.0 * (
            0.40 * min(1.0, peak_fire_area_ratio / 0.25)
            + 0.30 * fire_frame_ratio
            + 0.20 * max_fire_confidence
            + 0.10 * smoke_frame_ratio
        )

    score = round(score, 1)
    if score < 30:
        level = "LOW"
    elif score < 55:
        level = "MEDIUM"
    elif score < 75:
        level = "HIGH"
    else:
        level = "CRITICAL"
    return score, level
