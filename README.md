# smartmed
# SmartMed — Medicine Identification System

SmartMed reads GS1 QR codes and DataMatrix barcodes from medicine packaging to retrieve batch details and expiry information from a database — even when the printed text on a blister strip is cut off or unreadable.

> ⚠️ **All medicine records in this system are synthetic test data** created for development purposes only. They are not real pharmaceutical records and must not be used for clinical or safety decisions.

---

## Project Structure

```
SmartMed_New/
├── frontend/          React + Vite + TypeScript + Tailwind CSS
│   └── src/
│       ├── components/
│       │   ├── layout/    Navbar, Layout wrapper
│       │   ├── scanner/   CameraScanner, ImageUploader, ScanResultCard
│       │   └── ui/        ExpiryBadge, MedicineCard, EmptyState, ErrorAlert
│       ├── pages/         Landing, Dashboard, Scanner, Medicines, MedicineDetail, History, About
│       ├── services/      api.ts (Axios), gs1Parser.ts (client-side)
│       ├── hooks/         useScanner.ts (ZXing + camera logic)
│       └── types/         index.ts
├── backend/           Node.js + Express + TypeScript
│   └── src/
│       ├── config/        database.ts
│       ├── controllers/   healthController, medicineController, scanController
│       ├── models/        Medicine.ts, ScanHistory.ts
│       ├── routes/        health, medicine, scan
│       ├── services/      gs1Parser.ts, medicineService.ts, scanHistoryService.ts
│       ├── middleware/     errorHandler.ts, validate.ts
│       └── utils/         logger.ts, seedDatabase.ts
│   └── tests/             gs1Parser.test.ts, api.test.ts
├── .gitignore
└── README.md
```

---

## Quick Start

### Prerequisites
- Node.js 18+
- MongoDB (local or Atlas)
- npm

### 1. Backend Setup

```bash
cd backend

# Copy environment template
cp .env.example .env
# Edit .env with your MongoDB URI (see Environment Variables below)

# Install dependencies
npm install

# Seed the database with synthetic test records
npm run seed

# Start development server
npm run dev
```

The backend starts on **http://localhost:5000**.

### 2. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

The frontend starts on **http://localhost:5173**.

---

## Environment Variables

Create `backend/.env` based on `backend/.env.example`:

```env
# Local MongoDB
MONGODB_URI=mongodb://localhost:27017/smartmed

# MongoDB Atlas (replace with your connection string)
# MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/smartmed?retryWrites=true&w=majority

PORT=5000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:5173

RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=100
```

**Never commit `.env` to Git.** It is excluded via `.gitignore`.

### MongoDB Atlas Setup
1. Create a free cluster at https://cloud.mongodb.com
2. Create a database user with read/write access
3. Add your IP to the network access allowlist (or use 0.0.0.0/0 for development)
4. Copy the connection string into `MONGODB_URI`
5. Run `npm run seed` to populate test records

---

## API Endpoints

### Health
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Server and database health check |

### Medicines
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/medicines` | List medicines (paginated, searchable) |
| GET | `/api/medicines/:id` | Get medicine by MongoDB ID |
| POST | `/api/medicines/lookup` | Look up by GTIN and/or batch number |

**POST `/api/medicines/lookup` body:**
```json
{
  "gtin": "08901234567890",
  "batchNumber": "AMC2024001"
}
```
At least one of `gtin` or `batchNumber` is required.

### Scanner
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/scan/decode` | Decode a GS1 barcode and look up the medicine |
| GET | `/api/scan/history` | Get scan history |
| GET | `/api/scan/history/:id` | Get a single scan record |
| DELETE | `/api/scan/history` | Clear scan history |

**POST `/api/scan/decode` body:**
```json
{
  "rawData": "(01)08901234567890(17)260131(10)AMC2024001",
  "symbology": "DATA_MATRIX",
  "scanMethod": "camera",
  "sessionId": "optional-session-id"
}
```

---

## GS1 Application Identifiers Supported

| AI | Name | Format |
|----|------|--------|
| `(01)` | GTIN | 14 digits |
| `(17)` | Expiry Date | YYMMDD |
| `(10)` | Batch/Lot Number | Variable, max 20 chars |
| `(21)` | Serial Number | Variable, max 20 chars |

Both bracket format `(01)12345...` and raw concatenated format with FNC1 (ASCII 29) separators are supported.

---

## Test Medicine Records

After running `npm run seed`, these synthetic test records are available:

| Medicine | GTIN | Batch |
|----------|------|-------|
| Amoxiclav 625 | 08901234567890 | AMC2024001 |
| Metformin HCl 500 | 08901234567891 | MET2024002 |
| Pantoprazole 40 | 08901234567892 | PAN2024003 |
| Paracetamol 650 | 08901234567893 | PCM2024004 |
| Atorvastatin 10 | 08901234567894 | ATV2024005 |
| Cetirizine 10 | 08901234567895 | CTZ2024006 |
| Amlodipine 5 (expiring soon) | 08901234567896 | AML2024007 |
| Aspirin 75 (expired) | 08901234567897 | ASP2023008 |

**Test scan string:** `(01)08901234567890(17)260131(10)AMC2024001`

---

## Scanner Usage

### Camera Mode
1. Navigate to **Scanner** in the navigation bar
2. Select **Camera** tab
3. Click **Start Camera** and allow camera permissions
4. Point the camera at a GS1 QR code or DataMatrix on the medicine packaging
5. Hold steady — the scanner reads automatically
6. Results appear below the viewfinder

### Image Upload Mode
1. Navigate to **Scanner**
2. Select **Upload Image** tab
3. Click **Choose Image** or drag and drop an image
4. The image is decoded and results displayed immediately

### Supported Code Formats
- GS1 QR Code (with GTIN, expiry, batch encoded as GS1 Application Identifiers)
- GS1 DataMatrix (with FNC1 separators between variable-length fields)

---

## Running Tests

```bash
cd backend

# All tests
npm test

# GS1 parser tests only
npx jest tests/gs1Parser.test.ts --forceExit

# API integration tests (requires MongoDB)
MONGODB_URI=mongodb://localhost:27017/smartmed_test npx jest tests/api.test.ts --forceExit
```

**Test results:** 31 tests, 2 test suites — all passing.

---

## Build for Production

```bash
# Backend
cd backend
npm run build
npm start

# Frontend
cd frontend
npm run build
# Serve dist/ with any static file server
```

---

## Known Limitations

1. **ZXing DataMatrix scanning** requires good lighting and a clear, undistorted code. Performance varies by device camera quality.
2. **Camera permissions** must be granted by the browser. On iOS Safari, HTTPS is required for camera access.
3. **QR codes** with very dense GS1 encoding may require a stable hold for reliable decoding.
4. **MongoDB Atlas** requires network access configuration before the cloud database will accept connections.
5. The large JavaScript bundle (861 KB) is due to the ZXing barcode library. Dynamic import() code-splitting can reduce initial load time in a production deployment.

---

## Technology Stack

| Layer | Technologies |
|-------|-------------|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS 3, React Router 6, ZXing, Axios |
| Backend | Node.js, Express.js, TypeScript, Mongoose, Winston, Joi, Helmet |
| Database | MongoDB (local or Atlas), Mongoose ODM |
| Scanning | @zxing/library — QR Code + GS1 DataMatrix |
| Testing | Jest + babel-jest (backend), Supertest (API integration) |

---

## Security

- MongoDB credentials are only in `backend/.env` — never in source code or the browser
- Helmet.js security headers on all API responses
- Rate limiting: 100 requests per 15-minute window per IP
- Joi validation on all API inputs
- CORS restricted to `FRONTEND_ORIGIN`
- `.env` excluded from Git
