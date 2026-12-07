"""GarmentIQ-based automatic garment measurement helpers.

The geometric conversion is intentionally simple: one scalar pixel-to-cm
factor from a ruler segment. It assumes the garment and ruler are coplanar
and the camera is close to perpendicular to the surface.
"""
from __future__ import annotations

import math
from typing import Any


SUPPORTED_CLASSES = {
    "short sleeve top": "tops",
    "trousers": "bottomwear",
}


def euclidean_distance(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot(float(a[0]) - float(b[0]), float(a[1]) - float(b[1]))


def validate_calibration(
    ruler_start: tuple[float, float],
    ruler_end: tuple[float, float],
    reference_cm: float,
    image_width: int,
    image_height: int,
) -> tuple[float, float]:
    if not (0.5 <= float(reference_cm) <= 100):
        raise ValueError("Reference length must be between 0.5 and 100 cm.")
    for x, y in (ruler_start, ruler_end):
        if not (0 <= x <= image_width and 0 <= y <= image_height):
            raise ValueError("Ruler endpoint is outside the image.")
    pixels = euclidean_distance(ruler_start, ruler_end)
    if pixels < 15:
        raise ValueError("Selected ruler endpoints are too close (minimum 15 pixels).")
    return pixels, float(reference_cm) / pixels


def build_landmark_map(
    class_name: str,
    measurement_schema: dict[str, Any],
    refined_coords: Any,
    derived_coords: dict[str, Any] | None,
    detection_dict: dict[str, Any],
) -> dict[str, dict[str, Any]]:
    """Map schema landmark IDs to refined HRNet or derived coordinates."""
    import numpy as np

    derived_coords = derived_coords or {}
    points_array = np.asarray(refined_coords)
    if points_array.ndim == 3:
        points_array = points_array[0]
    if points_array.ndim != 2 or points_array.shape[-1] != 2:
        raise ValueError(f"Unexpected HRNet coordinate shape: {points_array.shape}")

    source_landmarks = (
        detection_dict.get(class_name, {}).get("landmarks", {})
        if isinstance(detection_dict, dict) else {}
    )

    needed_ids: set[str] = set()
    for details in measurement_schema.values():
        pair = details.get("landmarks", {})
        if pair.get("start") is not None:
            needed_ids.add(str(pair["start"]))
        if pair.get("end") is not None:
            needed_ids.add(str(pair["end"]))

    result: dict[str, dict[str, Any]] = {}
    for landmark_id in needed_ids:
        if landmark_id in derived_coords:
            point = derived_coords[landmark_id]
            x, y = float(point[0]), float(point[1])
            original = {}
        else:
            try:
                index = int(landmark_id) - 1
            except ValueError as exc:
                raise ValueError(f"Unsupported landmark ID: {landmark_id}") from exc
            if index < 0 or index >= len(points_array):
                raise ValueError(
                    f"Landmark {landmark_id} is not available in the model output."
                )
            x, y = float(points_array[index][0]), float(points_array[index][1])
            original = source_landmarks.get(landmark_id, {})

        result[landmark_id] = {
            "x": x,
            "y": y,
            "description": original.get("description", f"landmark_{landmark_id}"),
            "confidence": original.get("conf"),
            "derived": landmark_id in derived_coords,
        }
    return result


def calculate_measurements(
    measurement_schema: dict[str, Any],
    landmark_map: dict[str, dict[str, Any]],
    cm_per_pixel: float,
) -> tuple[dict[str, float], dict[str, dict[str, Any]]]:
    measurements: dict[str, float] = {}
    lines: dict[str, dict[str, Any]] = {}
    for name, details in measurement_schema.items():
        pair = details.get("landmarks", {})
        start_id, end_id = str(pair.get("start")), str(pair.get("end"))
        if start_id not in landmark_map or end_id not in landmark_map:
            raise ValueError(
                f"Cannot calculate '{name}': required landmarks "
                f"{start_id} and/or {end_id} are missing."
            )
        start = landmark_map[start_id]
        end = landmark_map[end_id]
        pixels = euclidean_distance((start["x"], start["y"]), (end["x"], end["y"]))
        measurements[name] = round(pixels * cm_per_pixel, 2)
        lines[name] = {
            "start_id": start_id,
            "end_id": end_id,
            "start": {"x": start["x"], "y": start["y"]},
            "end": {"x": end["x"], "y": end["y"]},
            "distance_pixels": round(pixels, 3),
        }
    return measurements, lines


def validation_report(
    predicted: dict[str, float], truth: dict[str, float] | None
) -> dict[str, Any] | None:
    if truth is None:
        return None
    common = sorted(set(predicted) & set(truth))
    if not common:
        raise ValueError("No matching manual measurements were supplied.")
    errors = {key: round(abs(predicted[key] - float(truth[key])), 2) for key in common}
    return {
        "absolute_errors_cm": errors,
        "mae_cm": round(sum(errors.values()) / len(errors), 3),
        "n": len(errors),
        "target_met": sum(errors.values()) / len(errors) <= 1.0,
    }

def detect_checkerboard_homography(
    image_path: str,
    image_width: int,
    image_height: int,
    square_size_mm: float = 23.0,
) -> dict[str, Any]:
    """
    Detect a 9x6 internal-corner checkerboard and calculate a
    perspective transform from image pixels to real-world centimetres.

    The printed board has 10x7 squares, hence 9x6 internal corners.
    """
    import cv2
    import numpy as np

    if not (10.0 <= float(square_size_mm) <= 100.0):
        raise ValueError("Checkerboard square size must be between 10 and 100 mm.")

    image = cv2.imread(str(image_path))
    if image is None:
        raise ValueError("Could not read the uploaded image for checkerboard detection.")

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    pattern_size = (9, 6)

    found, corners = cv2.findChessboardCornersSB(
        gray,
        pattern_size,
        flags=cv2.CALIB_CB_NORMALIZE_IMAGE
        | cv2.CALIB_CB_EXHAUSTIVE
        | cv2.CALIB_CB_ACCURACY,
    )

    if not found or corners is None or len(corners) != 54:
        raise ValueError(
            "Checkerboard not detected. Ensure the complete 10x7-square "
            "pattern is visible, flat, sharply focused and unobstructed."
        )

    image_points = corners.reshape(-1, 2).astype(np.float32)

    square_cm = float(square_size_mm) / 10.0

    # Coordinates of the 54 internal corners in the board plane.
    world_points = np.array(
        [
            [(col + 1) * square_cm, (row + 1) * square_cm]
            for row in range(6)
            for col in range(9)
        ],
        dtype=np.float32,
    )

    homography, inlier_mask = cv2.findHomography(
        image_points,
        world_points,
        method=0,
    )

    if homography is None or not np.isfinite(homography).all():
        raise ValueError("Could not calculate checkerboard perspective transformation.")

    projected = cv2.perspectiveTransform(
        image_points.reshape(-1, 1, 2),
        homography,
    ).reshape(-1, 2)

    errors = np.linalg.norm(projected - world_points, axis=1)
    reprojection_error_cm = float(np.mean(errors))

    if reprojection_error_cm > 0.15:
        raise ValueError(
            "Checkerboard calibration quality is poor "
            f"(mean corner error {reprojection_error_cm:.3f} cm). "
            "Flatten the paper and take another photograph."
        )

    return {
        "homography": homography.tolist(),
        "method": "checkerboard_homography",
        "pattern_inner_corners": [9, 6],
        "square_size_mm": float(square_size_mm),
        "detected_corners": int(len(image_points)),
        "expected_corners": 54,
        "reprojection_error_cm": round(reprojection_error_cm, 4),
        "image_width": int(image_width),
        "image_height": int(image_height),
    }


def calculate_measurements_with_homography(
    measurement_schema: dict[str, Any],
    landmark_map: dict[str, dict[str, Any]],
    homography: list[list[float]],
) -> tuple[dict[str, float], dict[str, dict[str, Any]]]:
    """Calculate garment distances after mapping image points to the board plane."""
    import cv2
    import numpy as np

    H = np.asarray(homography, dtype=np.float64)

    measurements: dict[str, float] = {}
    lines: dict[str, dict[str, Any]] = {}

    for name, details in measurement_schema.items():
        pair = details.get("landmarks", {})
        start_id = str(pair.get("start"))
        end_id = str(pair.get("end"))

        if start_id not in landmark_map or end_id not in landmark_map:
            raise ValueError(
                f"Cannot calculate '{name}': required landmarks "
                f"{start_id} and/or {end_id} are missing."
            )

        start = landmark_map[start_id]
        end = landmark_map[end_id]

        image_points = np.array(
            [[
                [float(start["x"]), float(start["y"])],
                [float(end["x"]), float(end["y"])],
            ]],
            dtype=np.float32,
        )

        world_points = cv2.perspectiveTransform(image_points, H)[0]
        start_world = world_points[0]
        end_world = world_points[1]

        distance_cm = float(np.linalg.norm(end_world - start_world))
        distance_pixels = euclidean_distance(
            (start["x"], start["y"]),
            (end["x"], end["y"]),
        )

        measurements[name] = round(distance_cm, 2)

        lines[name] = {
            "start_id": start_id,
            "end_id": end_id,
            "start": {"x": start["x"], "y": start["y"]},
            "end": {"x": end["x"], "y": end["y"]},
            "distance_pixels": round(distance_pixels, 3),
            "distance_cm": round(distance_cm, 3),
        }

    return measurements, lines