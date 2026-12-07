import pytest

from app.automatic_measurement import (
    validate_calibration,
    calculate_measurements,
    validation_report,
)


def test_calibration_scale():
    pixels, scale = validate_calibration((0, 0), (300, 0), 15, 1000, 1000)
    assert pixels == 300
    assert scale == pytest.approx(0.05)


def test_calibration_rejects_outside_points():
    with pytest.raises(ValueError):
        validate_calibration((-1, 0), (100, 0), 15, 1000, 1000)


def test_measurement_from_landmark_schema():
    schema = {
        "chest": {"landmarks": {"start": "1", "end": "2"}}
    }
    points = {
        "1": {"x": 0, "y": 0},
        "2": {"x": 400, "y": 0},
    }
    values, lines = calculate_measurements(schema, points, 0.1)
    assert values["chest"] == 40.0
    assert lines["chest"]["distance_pixels"] == 400


def test_validation_report():
    report = validation_report({"waist": 37.0, "hips": 47.4}, {"waist": 39.0, "hips": 46.0})
    assert report["mae_cm"] == 1.7
    assert report["n"] == 2
    assert report["target_met"] is False
