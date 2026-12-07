from __future__ import annotations

import io
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Query
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import create_engine, Column, Integer, String, DateTime, Text
from sqlalchemy.orm import declarative_base, sessionmaker
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from .garmentiq_engine import engine as garmentiq_engine

PROJECT_ROOT = Path(__file__).resolve().parents[1]
MAX_IMAGE_MB = float(os.getenv("MAX_IMAGE_MB", "12"))
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{(PROJECT_ROOT / 'garment_measurements.db').as_posix()}"
)
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
db_engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=db_engine, autoflush=False, autocommit=False)
Base = declarative_base()


class AutomaticMeasurementRecord(Base):
    __tablename__ = "automatic_measurements"
    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    garment_type = Column(String(80), nullable=False)
    model_version = Column(String(80), nullable=False)
    image_filename = Column(String(255), nullable=True)
    measurements_json = Column(Text, nullable=False)
    landmarks_json = Column(Text, nullable=False)
    calibration_json = Column(Text, nullable=False)
    validation_json = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)


Base.metadata.create_all(bind=db_engine)
app = FastAPI(
    title="GarmentVision Automatic Measurement",
    version="2.0.0",
    description="GarmentIQ pretrained HRNet + BiRefNet garment measurement research prototype."
)
app.mount("/static", StaticFiles(directory=str(PROJECT_ROOT / "static")), name="static")


@app.get("/", response_class=HTMLResponse)
def home():
    return HTMLResponse((PROJECT_ROOT / "static" / "index.html").read_text(encoding="utf-8"))


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "application": "GarmentVision Automatic",
        "inference_pipeline": "GarmentIQ HRNet + BiRefNet",
        "database": "configured",
        "garmentiq": garmentiq_engine.status,
    }


@app.post("/api/automatic/measure")
async def automatic_measure(
    garment_type: str = Form(...),
    image: UploadFile = File(...),
    calibration_mode: str = Form("ruler"),
    reference_cm: float | None = Form(None),
    ruler_x1: float | None = Form(None),
    ruler_y1: float | None = Form(None),
    ruler_x2: float | None = Form(None),
    ruler_y2: float | None = Form(None),
    checkerboard_square_mm: float = Form(23.0),
    manual_truth_json: str = Form(""),
    notes: str = Form(""),
):
    """Run GarmentIQ, calibrate from two ruler points and save the result."""
    aliases = {
        "top": "short sleeve top", "tshirt": "short sleeve top",
        "t-shirt": "short sleeve top", "short sleeve top": "short sleeve top",
        "trousers": "trousers", "pants": "trousers", "jeans": "trousers",
    }
    class_name = aliases.get(garment_type.strip().lower())
    if class_name is None:
        raise HTTPException(status_code=400, detail="Supported categories: short sleeve top and trousers.")

    content = await image.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")
    if len(content) > MAX_IMAGE_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Image exceeds {MAX_IMAGE_MB:g} MB.")

    manual_truth = None
    if manual_truth_json.strip():
        try:
            manual_truth = json.loads(manual_truth_json)
            if not isinstance(manual_truth, dict):
                raise ValueError("Manual truth must be a JSON object.")
            manual_truth = {str(k): float(v) for k, v in manual_truth.items()}
        except (json.JSONDecodeError, TypeError, ValueError) as exc:
            raise HTTPException(status_code=422, detail=f"Invalid manual truth JSON: {exc}")

    temp_path = None
    try:
        with Image.open(io.BytesIO(content)) as source:
            source.load()
            normalized = ImageOps.exif_transpose(source).convert("RGB")
            with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
                temp_path = Path(tmp.name)
            normalized.save(temp_path, format="JPEG", quality=95)
    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(status_code=400, detail="Could not decode uploaded image.")

    try:
        if calibration_mode == "ruler":
            if None in (reference_cm, ruler_x1, ruler_y1, ruler_x2, ruler_y2):
                raise HTTPException(
                    status_code=422,
                    detail="Ruler calibration requires a known length and two endpoints.",
                )

            ruler_start = (float(ruler_x1), float(ruler_y1))
            ruler_end = (float(ruler_x2), float(ruler_y2))

        elif calibration_mode == "checkerboard":
            ruler_start = None
            ruler_end = None

        else:
            raise HTTPException(status_code=422, detail="Invalid calibration method.")

        result = await run_in_threadpool(
            garmentiq_engine.analyze,
            str(temp_path),
            class_name,
            reference_cm,
            ruler_start,
            ruler_end,
            manual_truth,
            calibration_mode,
            checkerboard_square_mm,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        print(f"GARMENTIQ INFERENCE ERROR: {type(exc).__name__}: {exc}", flush=True)
        raise HTTPException(status_code=500, detail=f"GarmentIQ inference failed: {type(exc).__name__}: {exc}")
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)

    record = AutomaticMeasurementRecord(
        garment_type=class_name,
        model_version=result["model"],
        image_filename=(image.filename or "")[:255],
        measurements_json=json.dumps(result["measurements_cm"]),
        landmarks_json=json.dumps({"landmarks": result["landmarks"], "measurement_lines": result["measurement_lines"]}),
        calibration_json=json.dumps(result["calibration"]),
        validation_json=json.dumps(result["validation"]) if result["validation"] else None,
        notes=notes[:2000] if notes else None,
    )
    db = SessionLocal()
    try:
        db.add(record)
        db.commit()
        db.refresh(record)
        result["record_id"] = record.id
        result["created_at"] = record.created_at.isoformat() if record.created_at else None
        result["saved"] = True
    finally:
        db.close()
    return result


@app.get("/api/automatic/history")
def automatic_history(limit: int = Query(50, ge=1, le=200)):
    db = SessionLocal()
    try:
        rows = db.query(AutomaticMeasurementRecord).order_by(AutomaticMeasurementRecord.id.desc()).limit(limit).all()
        return {"items": [{
            "id": row.id,
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "garment_type": row.garment_type,
            "model_version": row.model_version,
            "measurements_cm": json.loads(row.measurements_json),
            "validation": json.loads(row.validation_json) if row.validation_json else None,
            "image_filename": row.image_filename,
            "notes": row.notes,
        } for row in rows]}
    finally:
        db.close()
