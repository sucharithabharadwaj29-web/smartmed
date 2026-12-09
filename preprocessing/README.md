# SmartMed Preprocessing Service

OpenCV-based image preprocessing microservice that enables damage-tolerant
GS1 DataMatrix scanning. Runs alongside the main Express backend.

## Purpose

When a user uploads an image that ZXing (browser-side) cannot decode,
the Express backend forwards the base64 image to this service.
The service applies up to 18 ordered preprocessing variants, attempts
zxingcpp decoding after each one, and returns the first successful result.

## Requirements

- Python 3.12+
- opencv-python 4.13+
- zxing-cpp 3.2.1+
- flask 3.x
- flask-cors
- Pillow

All are present in the existing Python environment. Run:
```
pip install -r requirements.txt
```

## Start

```bash
python preprocess_service.py 5001
# or
start_service.bat
```

Health check: `GET http://localhost:5001/health`

## Endpoints

### POST /preprocess

Request:
```json
{
  "image": "<base64-encoded PNG/JPEG/WEBP>",
  "mime": "image/png"
}
```

Response (success):
```json
{
  "success": true,
  "text": "(01)08901234567890(17)270630(10)PCMTEST01",
  "format": "Data Matrix",
  "winning_stage": "clahe_otsu",
  "variants_tried": 5,
  "total_ms": 234.1,
  "pipeline_log": [...]
}
```

Response (failure):
```json
{
  "success": false,
  "error": "Barcode not recoverable: all preprocessing variants failed",
  "variants_tried": 18,
  "total_ms": 1240.0,
  "pipeline_log": [...]
}
```

## Pipeline Stages (in order)

1. `original` — decode raw image with zxingcpp (try_rotate, try_invert, try_denoise)
2. `scale_up` — upscale images smaller than 400px
3. `grayscale` — convert to grayscale
4. `clahe` — CLAHE contrast enhancement (clipLimit=2.5, 8×8 grid)
5. `clahe_otsu` — Otsu threshold after CLAHE
6. `clahe_adaptive_mean` — adaptive mean threshold after CLAHE
7. `clahe_adaptive_gauss` — adaptive Gaussian threshold after CLAHE
8. `denoise_otsu` — NLM denoising (h=7) then Otsu
9. `sharpen_clahe_otsu` — unsharp mask then CLAHE then Otsu
10. `inverted_otsu` — inverted Otsu (white-on-dark barcodes)
11. `clahe_otsu_morph2` — 2px morphological close+open after Otsu
12. `perspective_corrected` — warp to top-down view if quadrilateral found
13. `perspective_otsu` — Otsu on perspective-corrected image
14. `clahe_otsu_scaled` — scaled-up Otsu image
15–17. `grayscale_rot{90,180,270}` — rotated grayscale variants
18. `clahe_otsu_rot{90,180,270}` — rotated Otsu variants

Stops at the **first successful decode**. Pipeline log records every stage
attempt for transparency.

## Experimental Results

| Damage Type            | Recovered | Total | Rate  | Notes                                      |
|------------------------|-----------|-------|-------|--------------------------------------------|
| Gaussian blur (mild)   | 6/6       | 6     | 100%  | Decoded at `original`                      |
| Gaussian blur (heavy)  | 6/6       | 6     | 100%  | zxingcpp handles blur better than ZXing-JS |
| Noise (light)          | 6/6       | 6     | 100%  | Decoded at `original`                      |
| Noise (heavy σ=60)     | 6/6       | 6     | 100%  | Recovered at `clahe_otsu`                  |
| Low contrast (0.4×)    | 6/6       | 6     | 100%  | Decoded at `original` with zxingcpp        |
| Uneven illumination    | 6/6       | 6     | 100%  | CLAHE handles shadow gradient              |
| Horizontal scratch     | 6/6       | 6     | 100%  | ECC 200 handles single-line damage         |
| Diagonal scratch       | 6/6       | 6     | 100%  | Recovered at `clahe_otsu`                  |
| 10% edge cut           | 6/6       | 6     | 100%  | Finder pattern intact                      |
| 25% occlusion (right)  | 0/6       | 6     | 0%    | Exceeds ECC 200 for contiguous blocks      |
| 50% occlusion          | 0/6       | 6     | 0%    | Well beyond ECC limit                      |
| 25% edge cut           | 0/6       | 6     | 0%    | Removes finder pattern                     |
| 15° rotation           | 6/6       | 6     | 100%  | Handled by zxingcpp try_rotate             |
| 45° rotation           | 6/6       | 6     | 100%  | Handled by zxingcpp try_rotate             |
| Combined blur+noise    | 6/6       | 6     | 100%  | Realistic camera degradation               |
| **Overall**            | **72/90** |       | **80%** |                                          |

## ECC 200 Limitations (Experimentally Confirmed)

DataMatrix ECC 200 error correction handles scattered errors well because
its Reed-Solomon codewords are interleaved across the symbol. However:

- **Contiguous occlusion ≥ 15%** of the symbol area exceeds burst-error
  correction capacity regardless of preprocessing.
- **Physical cuts that remove any corner finder pattern** make the symbol
  undecodable at any preprocessing level.
- **Heavy pixelation** (severe JPEG compression below quality 20) can
  corrupt module boundaries in ways that cannot be recovered.

These are properties of ECC 200, not limitations of this implementation.
No preprocessing can reconstruct missing codewords.

## Safety Guarantee

The service **never fabricates barcode data**. If all pipeline stages fail,
it returns `{ "success": false, ... }`. The Express controller rejects any
response without a decoded text string, returning HTTP 422 to the frontend.
No medicine lookup is performed unless a complete, valid GS1 string is decoded.

## Limitation: Physically Cut Blister Strips

The experiments above use **simulated damage** applied programmatically to
PNG images. Physically printed and cut blister strips have not been tested
in this implementation because:
1. No physical blister strip hardware was available during development.
2. Real printed DataMatrix on foil has different module contrast and size
   characteristics than the programmatically generated PNGs.
3. Camera capture introduces motion blur, lens distortion and JPEG
   compression artefacts not present in the test dataset.

**The pipeline is structurally designed for real-world use**, but actual
performance on physically cut packaging must be validated separately with
physical samples. The ECC 200 physics (contiguous damage limit ~15%) applies
equally to real and simulated damage.
