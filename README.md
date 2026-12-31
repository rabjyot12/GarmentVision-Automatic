
# GarmentVision Automatic

GarmentVision Automatic is an AI-powered garment measurement application that uses computer vision to identify garment features and calculate physical measurements from images.

The application combines pretrained deep learning models with geometric calibration to automate the garment measurement process.

## Features

- Automatic garment landmark detection.
- Garment segmentation.
- Automatic measurement calculation.
- Support for short-sleeve tops and trousers.
- Image upload and camera capture.
- Ruler-based calibration for converting pixel distances into centimetres.
- Measurement history and database storage.
- REST API powered by FastAPI.

## Technology Stack

| Component | Technology |
|---|---|
| Programming Language | Python |
| Deep Learning | PyTorch |
| Landmark Detection | HRNet |
| Garment Segmentation | BiRefNet |
| Backend | FastAPI |
| Database ORM | SQLAlchemy |
| Database | SQLite / PostgreSQL |
| Frontend | HTML, CSS, JavaScript |

## AI Models

The application uses pretrained GarmentIQ models:

- **HRNet:** Detects important garment landmarks.
- **BiRefNet:** Generates garment segmentation masks.
- **GarmentIQ Processing:** Refines garment landmarks and derives measurement points.

The detected garment features are processed by the measurement pipeline to calculate garment dimensions.

The application uses pretrained model weights and does not require model training during setup.

## Supported Garment Categories

- Top wear
- Bottom wear

## Application Workflow

1. Select the garment category.
2. Upload an image or capture a garment image.
3. Provide a known physical ruler/reference length.
4. Select the two endpoints of the reference segment.
5. The AI pipeline detects garment landmarks and calculates measurements.
6. View and save the resulting measurements.

## Installation and Setup

### Requirements

- Python 3.11 recommended
- Git
- Internet connection for downloading pretrained model weights

### 1. Clone the repository

```bash
git clone https://github.com/rabjyot12/GarmentVision-Automatic.git
cd GarmentVision-Automatic
```

### 2. Create a virtual environment

**Windows:**

```bash
python -m venv .venv
.venv\Scripts\Activate.ps1
```

**Linux / macOS:**

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install dependencies

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -r requirements-garmentiq.txt
```

### 4. Run the application

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 5. Open the application

- Application: http://127.0.0.1:8000/
- API documentation: http://127.0.0.1:8000/docs
- Health check: http://127.0.0.1:8000/api/health

## Model Downloads

The pretrained HRNet and BiRefNet weights are downloaded automatically when the first measurement request is made.

The downloaded weights are cached locally in:

```text
models/garmentiq/
```

You can also configure a custom model directory using the `GARMENTIQ_MODEL_DIR` environment variable.

An internet connection is required for the initial model download.

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Application and model health status |
| POST | `/api/automatic/measure` | Process an image and calculate garment measurements |
| GET | `/api/automatic/history` | Retrieve previous measurement records |

Interactive API documentation is available at `/docs`.

## Database

The application uses SQLite by default for storing measurement records and metadata.

PostgreSQL can also be configured using the `DATABASE_URL` environment variable.


## License

Add the appropriate license information before distributing this project.
