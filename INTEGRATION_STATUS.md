# Clean GarmentIQ build — verification status

## Removed from this build
- ResNet18 `garmentvision_v3_fit` model and checkpoint.
- Older baseline v2.1 model checkpoint.
- Legacy prediction endpoints and legacy user interface.
- Old training scripts, reports and nested model-export archive.

## Runtime inference path
- `app/garmentiq_engine.py`: lazy loading of pretrained GarmentIQ HRNet and
  BiRefNet, landmark detection, segmentation, refinement, derivation and
  measurement calculation.
- `app/automatic_measurement.py`: ruler calibration, landmark geometry and
  optional validation metrics.
- `app/main.py`: only the automatic measurement UI/API and automatic history DB.

## Tests performed in the build environment
- `python -m compileall -q app` — passed.
- `python -m pytest -q` — 4 passed.
- FastAPI TestClient smoke checks for `/`, `/api/health`,
  `/api/automatic/history` and `/openapi.json` — all returned HTTP 200.
- Confirmed `main.py` contains no v3 checkpoint loading, ResNet prediction
  endpoints or legacy UI route.

## Not yet verified
- Actual pretrained HRNet and BiRefNet loading/inference through this clean
  packaged web application on the user's Windows machine.
- Full image-to-measurement-to-database workflow on the user's machine.
- Deployment performance on Render.

The pretrained weights are downloaded on first measurement request and are not
included in the ZIP. This remains a research prototype, not a validated
measuring instrument.
