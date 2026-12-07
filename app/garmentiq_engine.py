"""Lazy-loaded GarmentIQ pretrained inference engine.

Model weights are downloaded on first use. No model training is performed.
This module follows the independently tested Colab calls.
"""
from __future__ import annotations

import os
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .automatic_measurement import (
    SUPPORTED_CLASSES,
    build_landmark_map,
    calculate_measurements,
    calculate_measurements_with_homography,
    detect_checkerboard_homography,
    validate_calibration,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = Path(os.getenv("GARMENTIQ_MODEL_DIR", str(PROJECT_ROOT / "models" / "garmentiq")))
HRNET_PATH = MODEL_DIR / "hrnet.pth"
BIREFNET_PATH = MODEL_DIR / "birefnet" / "model.safetensors"

HRNET_URL = (
    "https://huggingface.co/lygitdata/garmentiq/resolve/main/hrnet.pth"
)
BIREFNET_URL = (
    "https://huggingface.co/lygitdata/BiRefNet_garmentiq_backup/"
    "resolve/main/model.safetensors"
)

class GarmentIQEngine:
    def __init__(self) -> None:
        self._loaded = False
        self._load_error: str | None = None
        self._giq = None
        self._hrnet = None
        self._birefnet = None
        self._classes = None
        self._derivation_dict = None
        self._device = "cpu"

    @property
    def status(self) -> dict[str, Any]:
        return {
            "enabled": os.getenv("ENABLE_GARMENTIQ", "true").lower() in {"1", "true", "yes"},
            "loaded": self._loaded,
            "device": self._device,
            "model": "GarmentIQ pretrained HRNet + BiRefNet",
            "load_error": self._load_error,
            "supported_classes": list(SUPPORTED_CLASSES),
        }

    @staticmethod
    def _download(url: str, destination: Path) -> None:
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists() and destination.stat().st_size > 1_000_000:
            return
        temp_path = destination.with_suffix(destination.suffix + ".download")
        request = urllib.request.Request(
            url, headers={"User-Agent": "GarmentVision/1.0"}
        )
        try:
            with urllib.request.urlopen(request, timeout=180) as response, open(temp_path, "wb") as out:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
            if temp_path.stat().st_size < 1_000_000:
                raise RuntimeError(f"Downloaded model file is unexpectedly small: {destination.name}")
            temp_path.replace(destination)
        finally:
            if temp_path.exists():
                temp_path.unlink()

    def load(self) -> None:
        if self._loaded:
            return
        if os.getenv("ENABLE_GARMENTIQ", "true").lower() not in {"1", "true", "yes"}:
            raise RuntimeError(
                "GarmentIQ is disabled. Set ENABLE_GARMENTIQ=true to enable it."
            )
        try:
            import torch
            import garmentiq as giq
            from garmentiq.garment_classes import garment_classes
            from garmentiq.landmark.detection.model_definition import PoseHighResolutionNet
            from garmentiq.landmark.derivation.derivation_dict import derivation_dict
            from garmentiq.segmentation.model_definition.birefnet import (
                BiRefNet,
                load_birefnet_config,
            )

            self._device = "cuda" if torch.cuda.is_available() else "cpu"
            self._download(HRNET_URL, HRNET_PATH)
            self._download(BIREFNET_URL, BIREFNET_PATH)

            # These are the same model-loading calls used in the validated Colab test.
            self._hrnet = giq.landmark.detection.load_model(
                model_path=str(HRNET_PATH),
                model_class=PoseHighResolutionNet(),
            )
            self._birefnet = giq.segmentation.load_model(
                model_class=BiRefNet,
                model_path=str(BIREFNET_PATH),
                model_args=load_birefnet_config(),
            )
            self._giq = giq
            self._classes = garment_classes
            self._derivation_dict = derivation_dict
            self._loaded = True
            self._load_error = None
        except Exception as exc:
            self._load_error = f"{type(exc).__name__}: {exc}"
            raise RuntimeError(
                "Could not load GarmentIQ pretrained models. "
                f"Details: {self._load_error}"
            ) from exc

    def analyze(
        self,
        image_path: str,
        class_name: str,
        reference_cm: float | None = None,
        ruler_start: tuple[float, float] | None = None,
        ruler_end: tuple[float, float] | None = None,
        manual_truth: dict[str, float] | None = None,
        calibration_mode: str = "ruler",
        checkerboard_square_mm: float = 23.0,
    ) -> dict[str, Any]:
        self.load()
        if class_name not in SUPPORTED_CLASSES:
            raise ValueError(
                "Supported initial categories are 'short sleeve top' and 'trousers'."
            )

        with Image.open(image_path) as im:
            image = im.convert("RGB")
            image_width, image_height = image.size

        homography = None

        if calibration_mode == "checkerboard":
            calibration = detect_checkerboard_homography(
                image_path=image_path,
                image_width=image_width,
                image_height=image_height,
                square_size_mm=checkerboard_square_mm,
            )
            homography = calibration["homography"]
            calibration_pixels = None
            cm_per_pixel = None

        elif calibration_mode == "ruler":
            if ruler_start is None or ruler_end is None or reference_cm is None:
                raise ValueError("Ruler calibration requires two endpoints and a known length.")

            calibration_pixels, cm_per_pixel = validate_calibration(
                ruler_start, ruler_end, reference_cm, image_width, image_height
            )

            calibration = {
                "method": "single ruler segment; planar scalar scale",
                "reference_cm": float(reference_cm),
                "ruler_pixels": round(calibration_pixels, 3),
                "cm_per_pixel": round(cm_per_pixel, 8),
                "image_width": image_width,
                "image_height": image_height,
            }

        else:
            raise ValueError("Unsupported calibration method.")

        giq = self._giq
        coords, maxvals, detection_dict = giq.landmark.detect(
            class_name=class_name,
            class_dict=self._classes,
            image_path=image_path,
            model=self._hrnet,
            scale_std=200.0,
            resize_dim=[288, 384],
            normalize_mean=[0.485, 0.456, 0.406],
            normalize_std=[0.229, 0.224, 0.225],
            device=self._device,
        )

        original_img, mask = giq.segmentation.extract(
            model=self._birefnet,
            image_path=image_path,
            resize_dim=(1024, 1024),
            normalize_mean=[0.485, 0.456, 0.406],
            normalize_std=[0.229, 0.224, 0.225],
            device=self._device,
        )

        refined_coords, refined_dict = giq.landmark.refine(
            class_name=class_name,
            detection_np=coords,
            detection_conf=maxvals,
            detection_dict=detection_dict,
            mask=mask,
            window_size=5,
            ksize=(11, 11),
            sigmaX=0.0,
        )

        derived_coords, final_dict = giq.landmark.derive(
            class_name=class_name,
            detection_dict=refined_dict,
            derivation_dict=self._derivation_dict,
            landmark_coords=refined_coords,
            np_mask=mask,
        )

        measurement_schema = (
            final_dict.get(class_name, {}).get("measurements")
            or refined_dict.get(class_name, {}).get("measurements")
            or detection_dict.get(class_name, {}).get("measurements")
        )
        if not measurement_schema:
            raise RuntimeError(f"GarmentIQ returned no measurement schema for {class_name}.")

        landmark_map = build_landmark_map(
            class_name=class_name,
            measurement_schema=measurement_schema,
            refined_coords=refined_coords,
            derived_coords=derived_coords,
            detection_dict=refined_dict,
        )
        if calibration_mode == "checkerboard":
            measurements_cm, measurement_lines = calculate_measurements_with_homography(
                measurement_schema,
                landmark_map,
                homography,
            )
        else:
            measurements_cm, measurement_lines = calculate_measurements(
                measurement_schema,
                landmark_map,
                cm_per_pixel,
            )

        if manual_truth is not None:
            if set(manual_truth) != set(measurements_cm):
                raise ValueError(
                    "Manual truth keys must exactly match the returned measurement names: "
                    + ", ".join(measurements_cm)
                )
            if any(float(v) <= 0 or float(v) > 300 for v in manual_truth.values()):
                raise ValueError("Manual measurements must be between 0 and 300 cm.")

        from .automatic_measurement import validation_report
        validation = validation_report(measurements_cm, manual_truth)

        # Convert the segmentation mask to a compact, original-resolution 8-bit PNG.
        import cv2
        mask_np = mask.detach().cpu().numpy() if hasattr(mask, "detach") else np.asarray(mask)
        mask_np = np.squeeze(mask_np)
        if mask_np.ndim == 3:
            mask_np = mask_np[..., 0]
        mask_u8 = np.clip(mask_np, 0, 1) * 255 if mask_np.max() <= 1.0 else np.clip(mask_np, 0, 255)
        mask_u8 = mask_u8.astype(np.uint8)
        mask_u8 = cv2.resize(mask_u8, (image_width, image_height), interpolation=cv2.INTER_NEAREST)
        mask_b64 = None
        try:
            import base64
            from io import BytesIO
            mask_image = Image.fromarray(mask_u8, mode="L")
            buffer = BytesIO()
            mask_image.save(buffer, format="PNG", optimize=True)
            mask_b64 = base64.b64encode(buffer.getvalue()).decode("ascii")
        except Exception:
            mask_b64 = None

        return {
            "garment_type": class_name,
            "category_group": SUPPORTED_CLASSES[class_name],
            "measurements_cm": measurements_cm,
            "measurement_lines": measurement_lines,
            "landmarks": landmark_map,
            "calibration": calibration,
            "validation": validation,
            "segmentation_mask_png_base64": mask_b64,
            "model": "GarmentIQ pretrained HRNet + BiRefNet",
            "status": "research_prototype",
            "warning": (
                "Research prototype. Assumes ruler and garment are coplanar and the camera "
                "is near-perpendicular. Results are not guaranteed accurate; validate each "
                "measurement definition against physical measurements."
            ),
        }


engine = GarmentIQEngine()
