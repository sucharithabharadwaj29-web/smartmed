# SmartMed — Medicine Identification System

SmartMed reads GS1 QR codes and DataMatrix barcodes from medicine packaging to retrieve batch details and expiry information from a database — including when the printed text on a blister strip is cut, faded, or unreadable.

> ⚠️ **All medicine records are synthetic test data** created for development and demonstration only. They are not real pharmaceutical records and must not be used for clinical or safety decisions.

---

## Features

| Category | Feature |
|---|---|
| Scanning | ZXing live camera scan (QR + DataMatrix) |
| Scanning | Image upload with automatic two-pass decode |
| Scanning | Multi-frame camera fallback via OpenCV (triggered after 2.5 s of failed ZXing) |
| GS1 | Parses AIs (01) GTIN, (17) expiry, (10) batch, (21) serial; bracket and raw FNC1 format |
| GS1 | GS1 Modulo-10 GTIN check-digit validation — invalid GTINs are rejected before any DB lookup |
| Preprocessing | 18-variant OpenCV pipeline (CLAHE, Otsu, adaptive threshold, denoising, perspective correction, Hough, glare suppression, rotations) |
| Damage classification | 5 error types with actionable guidance: GLARE_DETECTED, SEVERE_DISTORTION, BARCODE_STRUCTURE_MISSING, LOCALISATION_FAILED, UNREADABLE |
| Medicine lookup | GTIN + batch → MongoDB → returns name, composition, expiry status, manufacturer |
| Expiry display | Valid / expiring soon / expired with days-remaining |
| Medicine CRUD | List, search, view, update, delete via REST API |
| Scan history | Full record of every scan attempt with GS1 data, status, and symbology |
| UI | 7 pages: Landing, Dashboard, Scanner, Medicines, Medicine Detail, History, About |

---

## Architecture

```
React (Vite + TS + Tailwind)   ←→   Express (Node + TS)   ←→   MongoDB Atlas
        |                                   |
        |  Pass 1: ZXing (browser)          |
        |  Pass 2: POST /api/scan/preprocess or /preprocess-multiframe
        |                                   ↓
                                    Python Flask + OpenCV + zxingcpp
```

### Services and ports

| Service | Port | Start command |
|---|---|---|
| React frontend | 5173 | `cd frontend && npm run dev` |
| Express backend | 5000 | `cd backend && npm run dev` |
| Python preprocessing | 5001 | `cd preprocessing && python preprocess_service.py 5001` |

---

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript 7, Vite 8, Tailwind CSS 3, React Router 7, ZXing (`@zxing/library`), Axios |
| Backend | Node.js 24, Express 4, TypeScript 5, Mongoose 8, Winston, Joi, Helmet, express-rate-limit |
| Database | MongoDB (local or Atlas), Mongoose ODM |
| Preprocessing | Python 3.12, Flask, OpenCV 4.13, zxingcpp 3.2.1, NumPy, Pillow |
| Testing | Jest + babel-jest + Supertest (backend), Python built-in scripts |

---

## Prerequisites

- **Node.js 18+** (tested on 24.x)
- **npm 9+**
- **Python 3.12+**
- **MongoDB** — local (`mongod`) or [MongoDB Atlas](https://cloud.mongodb.com) free cluster

---

## Installation

### 1. Clone or unzip the project

```
SmartMed_New/
├── frontend/
├── backend/
├── preprocessing/
└── README.md
```

### 2. Install backend dependencies

```bash
cd backend
npm install
```

### 3. Install frontend dependencies

```bash
cd frontend
npm install
```

### 4. Install Python preprocessing dependencies

```bash
cd preprocessing
pip install flask flask-cors opencv-python numpy zxing-cpp Pillow
```

Or using `requirements.txt`:

```bash
pip install -r preprocessing/requirements.txt
```

---

## Environment variables

Create `backend/.env` based on `backend/.env.example`:

```env
# MongoDB — local
MONGODB_URI=mongodb://localhost:27017/smartmed

# MongoDB Atlas (replace with your connection string)
# MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/smartmed?retryWrites=true&w=majority

PORT=5000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:5173

RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=100

# Python preprocessing service
PREPROCESS_SERVICE_URL=http://localhost:5001
PREPROCESS_TIMEOUT_MS=15000
```

**Never commit `.env` to version control.** It is excluded by `.gitignore`.

---

## Seed the database

Populates 8 synthetic test records matched to the generated test barcodes:

```bash
cd backend
npm run seed
```

---

## Start all services

Open three terminals:

**Terminal 1 — Python preprocessing service**
```bash
cd preprocessing
python preprocess_service.py 5001
```

**Terminal 2 — Express backend**
```bash
cd backend
npm run dev
```

**Terminal 3 — React frontend**
```bash
cd frontend
npm run dev
```

Then open **http://localhost:5173**.

---

## API overview

### Health

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Server and database status |

### Medicines

| Method | Path | Description |
|---|---|---|
| GET | `/api/medicines` | List medicines (paginated, searchable) |
| GET | `/api/medicines/:id` | Get medicine by MongoDB ID |
| POST | `/api/medicines/lookup` | Look up by GTIN and/or batch number |
| PUT | `/api/medicines/:id` | Partial update of a medicine record |
| DELETE | `/api/medicines/:id` | Delete a medicine record |

**POST `/api/medicines/lookup` body:**
```json
{ "gtin": "08901234567890", "batchNumber": "PCMTEST01" }
```

### Scanner

| Method | Path | Description |
|---|---|---|
| POST | `/api/scan/decode` | Decode raw GS1 text → lookup |
| POST | `/api/scan/preprocess` | Base64 image → OpenCV pipeline → decode → lookup |
| POST | `/api/scan/preprocess-multiframe` | 2–8 base64 frames → align → composite → decode → lookup |
| GET | `/api/scan/preprocess-health` | Check if Python service is reachable |
| GET | `/api/scan/history` | Paginated scan history |
| DELETE | `/api/scan/history` | Clear scan history |

---

## GS1 DataMatrix support

Supported Application Identifiers:

| AI | Name | Format |
|---|---|---|
| `(01)` | GTIN | 14 digits (Modulo-10 check digit validated) |
| `(17)` | Expiry date | YYMMDD (day 00 = last day of month) |
| `(10)` | Batch/lot number | Variable, max 20 chars |
| `(21)` | Serial number | Variable, max 20 chars |

Both bracket format `(01)12345…` and raw concatenated format with FNC1 (ASCII 29) separators are supported.

---

## Image preprocessing pipeline

When ZXing (browser) fails to decode an image, the Express backend forwards the base64 image to the Python service, which runs up to 18 preprocessing variants in order:

| Stage | Description |
|---|---|
| `original` | Direct zxingcpp decode |
| `scale_up` | Upscale images smaller than 400 px |
| `glare_suppressed` | Inpaint specular highlights (< 40% coverage) |
| `clahe_8x8` / `clahe_4x4` | CLAHE at two tile scales |
| `clahe_otsu` | Otsu threshold after CLAHE |
| `clahe_ghisto` / `clahe_fixed` | Alternative zxingcpp binarizers |
| `clahe_adaptive_mean/gauss` | Adaptive thresholding |
| `denoise_otsu` | NLMeans denoising → Otsu (noisy images only) |
| `sharpen_clahe_otsu` | Unsharp mask → CLAHE → Otsu (blurry images only) |
| `perspective_corrected` | Contour quadrilateral warp |
| `hough_perspective` | Hough-line fallback warp |
| Rotations | 90°/180°/270° on selected stages |

**Experimentally measured recovery rate: 114/132 cases (86%)** across 22 damage types.

---

## Multi-frame scanning workflow

**Upload mode:** ZXing → (if fails) → single-frame OpenCV pipeline.

**Camera mode:** ZXing (continuous) → (if no decode after 2.5 s) → multi-frame fallback:

1. Capture 5 frames from the live video element (every 160 ms).
2. Align frames to the lowest-glare reference via phase correlation.
3. Reject misaligned frames (> 40 px shift or SSIM < 0.30).
4. Build per-pixel minimum composite (suppresses specular highlights).
5. Run the standard OpenCV preprocessing pipeline on the composite.
6. Fall back to the best single frame if composite fails.

A 10-second cooldown is applied after each failed fallback attempt to avoid hammering the service.

---

## Test barcodes

After running `npm run seed`, these GTINs/batches are in the database:

| Medicine | GTIN | Batch |
|---|---|---|
| Paracetamol 650 | 08901234567890 | PCMTEST01 |
| Metformin HCl 500 | 08901234567906 | METTEST02 |
| Amoxiclav 625 | 08901234567913 | AMCTEST03 |
| Cetirizine 10 | 08901234567920 | CTZTEST04 |
| Aspirin 75 (expired) | 08901234567937 | ASPTEST05 |
| Amlodipine 5 (expiring soon) | 08901234567944 | AMLTEST06 |
| Pantoprazole 40 | 08901234567807 | PAN2024003 |
| Atorvastatin 10 | 08901234567852 | ATV2024005 |

Regenerate the barcode images:
```bash
cd backend
node generateTestBarcodes.cjs
```

---

## Running tests

### Backend (Jest)
```bash
cd backend
npx jest --forceExit
```
Expected: **58/58 pass** (4 suites: gs1Parser, api, preprocess, crud).

### Python pipeline
```bash
cd preprocessing
python -X utf8 test_pipeline.py
python -X utf8 test_classification_and_multiframe.py
```
Expected: **5 suites pass / 9/9 classification pass**.

### Damage regression (132 cases)
```bash
cd preprocessing
python -X utf8 run_damage_tests.py
```
Expected: **114/132 (86%)** — 18 failures are ECC 200 physical limits.

---

## Known limitations

1. **Crumpled foil is not recoverable** — 3D geometric module displacement exceeds ECC 200 capacity at all tested severities. The scanner correctly identifies this as `SEVERE_DISTORTION` and advises the user to flatten the packaging.

2. **Torn labels with ≥ 30% missing** — the GS1 DataMatrix right timing row is physically absent; the decoder cannot determine symbol dimensions (`BARCODE_STRUCTURE_MISSING`).

3. **Contiguous occlusion ≥ 18%** — covers more contiguous codewords than ECC 200 can correct. Scattered damage of the same percentage (noise, light scratches) is fully recoverable.

4. **Camera multi-frame** — the fallback works with synthetic test images. Real-world performance on a physical device depends on camera quality, ambient lighting, and packaging surface. No physical device testing was performed.

5. **GTIN check digit** — enforced at the parser level. Medicine records with wrong check digits already in the database (from earlier seed runs) will not be matched by scans. Run `npm run seed` to repopulate valid records.

6. **No frontend runtime tests** — component tests do not exist. TypeScript + production build is the only frontend verification.

7. **Multi-frame camera UI** — the multi-frame fallback triggers automatically in the camera scanner. There is no manual "scan damaged barcode" button in the UI; the fallback is invisible to the user except for status text.

---

## Folder structure

```
SmartMed_New/
├── backend/
│   ├── src/
│   │   ├── config/            database.ts
│   │   ├── controllers/       health, medicine, scan, preprocess
│   │   ├── middleware/        errorHandler, validate
│   │   ├── models/            Medicine.ts, ScanHistory.ts
│   │   ├── routes/            health, medicine, scan
│   │   ├── services/          gs1Parser, medicineService, preprocessService, scanHistoryService
│   │   └── utils/             logger, medicineUtils, seedDatabase
│   ├── tests/                 api, crud, gs1Parser, preprocess
│   ├── test-barcodes/         6 synthetic GS1 DataMatrix PNG files
│   ├── .env.example
│   └── package.json
├── frontend/
│   └── src/
│       ├── components/        layout, scanner, ui
│       ├── hooks/             useScanner.ts
│       ├── pages/             Landing, Dashboard, Scanner, Medicines, MedicineDetail, History, About
│       ├── services/          api.ts, gs1Parser.ts
│       └── types/             index.ts
├── preprocessing/
│   ├── preprocess_service.py  Flask + OpenCV + zxingcpp service
│   ├── test_pipeline.py
│   ├── test_classification_and_multiframe.py
│   ├── run_damage_tests.py
│   ├── generate_damage_tests.py
│   └── requirements.txt
└── README.md
```
