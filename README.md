# GarmentVision Automatic — GarmentIQ prototype

A standalone automatic garment-measurement research prototype using pretrained
GarmentIQ models. The previous ResNet18 v3 estimator and its training artifacts
are intentionally excluded; this application does not load or fall back to v3.

## Inference pipeline

- **HRNet:** pretrained garment landmark detection.
- **BiRefNet:** pretrained garment segmentation.
- **GarmentIQ refinement and derivation:** refines detected landmarks and derives
  the garment-specific measurement endpoints.
- **Ruler geometry:** converts pixel distances to centimetres using a manually
  selected reference segment.
- **FastAPI + SQLAlchemy:** saves measurement metadata and results in SQLite by
  default, with PostgreSQL supported through `DATABASE_URL`.

No model training is performed by this application.

## Supported categories

The initial tested categories are `short sleeve top` and `trousers`. GarmentIQ's
own measurement schema determines which measurements are returned. The tested
trousers schema returns waist, full length, front rise and hips; it does not
currently return inseam, knee width, thigh width or leg opening.

## Local setup (Windows, Python 3.11 recommended)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -r requirements-garmentiq.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000/`. API documentation is at `/docs`; health is at
`/api/health`.

## First inference

HRNet and BiRefNet weights download lazily on the first measurement request and
are cached under `models/garmentiq/` (or `GARMENTIQ_MODEL_DIR`). This requires
internet access and can take several minutes. These pretrained weights are not
bundled in the ZIP. The app uses CPU when CUDA is unavailable.

## Workflow

1. Select short-sleeve top or trousers.
2. Capture or upload a clear, flat-lay garment image.
3. Enter the known ruler segment length.
4. Select the two ruler endpoints only. Garment measurement points are detected
   automatically; the user does not click garment endpoints.
5. Run automatic measurement and save.

## API

- `GET /api/health`
- `POST /api/automatic/measure`
- `GET /api/automatic/history?limit=50`

The measurement endpoint accepts multipart fields `garment_type`, `image`,
`reference_cm`, `ruler_x1`, `ruler_y1`, `ruler_x2`, `ruler_y2`, and optional
`manual_truth_json` and `notes`.

## Research limitations

This is not a validated measuring instrument. Scalar ruler calibration assumes
the ruler and garment are coplanar and the camera is near-perpendicular; full
perspective rectification is not implemented. The app processes a captured or
uploaded still image rather than continuously measuring a video stream.

The previous physical checks were one top (MAE 2.41 cm across five outputs) and
one trouser (MAE 4.62 cm across four outputs). These are single-garment
experiments, not category-wide performance claims. Actual pretrained inference
through this packaged web app still needs to be verified on the target machine.
