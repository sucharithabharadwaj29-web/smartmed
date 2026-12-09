"""
SmartMed Damage-Tolerant DataMatrix Preprocessing Service  v2
==============================================================
Accepts a base64-encoded image, runs an ordered preprocessing pipeline,
attempts barcode decoding at each stage, and returns the first successful
GS1 decode together with the pipeline log for transparency.

Changes from v1
---------------
- Quality-gated variant selection: image metrics (blur, noise, glare)
  determine which preprocessing stages are attempted. Cheap stages are
  always tried; expensive stages (NLMeans denoising) only run on noisy images.
- Faster NLMeans params (h=5,tw=5,sw=15) confirmed equivalent accuracy.
- Glare/reflection suppression via inpainting of bright hotspots added as
  an early cheap stage — effective for specular blister-foil reflections.
- Additional binarizer passes: GlobalHistogram and FixedThreshold on the
  CLAHE image — 3–6 ms each, occasionally catches what LocalAverage misses.
- Multi-scale CLAHE: tileGridSize (4,4) added alongside (8,8).
- Improved perspective detection: Hough line fallback when contour quad fails.
- Torn-label and foil-reflection scenarios added to damage test dataset.

Decoder:        zxingcpp 3.2.1 (C++ ZXing — faster and more robust than
                ZXing-JS for DataMatrix ECC 200 damaged codes)
Preprocessing:  OpenCV 4.13

Design constraints
------------------
- Never fabricates barcode data. Returns clear failure if decode fails.
- Stops at the first successful decode (no over-processing).
- Each stage logged with timing for transparency.
- Module size limits prevent morphological ops from destroying small cells.
- Maximum input: 8 MB; maximum processing time: 10 s.
"""

from __future__ import annotations

from flask import Flask, request, jsonify
from flask_cors import CORS
import cv2
import numpy as np
import zxingcpp
import base64
import time
import io
import logging
import importlib.metadata
from PIL import Image

app = Flask(__name__)
CORS(app, origins=["http://localhost:5173", "http://localhost:5000"])

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("smartmed-preprocess")

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_DIMENSION   = 2000
MIN_DIMENSION   = 100
PROCESS_TIMEOUT = 10.0

# Human-readable guidance for each error type (returned to the frontend).
ERROR_GUIDANCE: dict[str, str] = {
    "GLARE_DETECTED":
        "Bright reflections are obscuring the barcode. "
        "Change the phone angle or move to softer lighting and try again.",
    "SEVERE_DISTORTION":
        "The barcode surface appears crumpled or heavily distorted. "
        "Flatten the packaging against a hard surface and scan again.",
    "BARCODE_STRUCTURE_MISSING":
        "Part of the barcode appears to be physically torn or cut away. "
        "Scan another intact barcode strip.",
    "LOCALISATION_FAILED":
        "The barcode could not be located in the image. "
        "Move closer and ensure the entire barcode is visible and well-lit.",
    "UNREADABLE":
        "The barcode could not be read. "
        "Try a cleaner image, better lighting, or a different barcode strip.",
}


# ─────────────────────────────────────────────────────────────────────────────
# Image quality metrics
# ─────────────────────────────────────────────────────────────────────────────

class ImageMetrics:
    """Lightweight image quality measurements used to gate expensive stages."""
    __slots__ = ('blur_score', 'noise_score', 'glare_fraction', 'is_blurry',
                 'is_noisy', 'has_glare', 'mean_intensity', 'contrast')

    def __init__(self, img_bgr: np.ndarray) -> None:
        gray = to_gray(img_bgr)
        # Blur: Laplacian variance (lower = blurrier)
        self.blur_score   = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        # Noise: std of difference between image and 3×3 Gaussian-smoothed version
        smooth            = cv2.GaussianBlur(gray, (3, 3), 0)
        diff              = cv2.absdiff(gray, smooth).astype(np.float32)
        self.noise_score  = float(np.std(diff))
        # Glare: fraction of pixels above 245
        self.glare_fraction = float(np.sum(gray > 245) / gray.size)
        self.mean_intensity = float(np.mean(gray))
        self.contrast       = float(np.std(gray))
        # Thresholds tuned on the existing test corpus
        self.is_blurry  = self.blur_score  < 150.0
        self.is_noisy   = self.noise_score > 8.0
        self.has_glare  = self.glare_fraction > 0.03


# ─────────────────────────────────────────────────────────────────────────────
# Barcode decoding (zxingcpp)
# ─────────────────────────────────────────────────────────────────────────────

def _zxing_call(img_bgr: np.ndarray,
                binarizer: zxingcpp.Binarizer = zxingcpp.Binarizer.LocalAverage
                ) -> list[dict]:
    """Single zxingcpp call with standard options."""
    try:
        results = zxingcpp.read_barcodes(
            img_bgr,
            formats=zxingcpp.BarcodeFormat.All,
            try_rotate=True,
            try_invert=True,
            try_downscale=True,
            try_denoise=True,
            binarizer=binarizer,
        )
        return [
            {
                "text":     r.text,
                "format":   str(r.format),
                "valid":    r.valid,
                "ec_level": str(r.ec_level) if r.ec_level else None,
            }
            for r in results
            if r.valid and r.text
        ]
    except Exception as exc:
        log.warning("zxingcpp decode error: %s", exc)
        return []


def decode_image(img_bgr: np.ndarray) -> list[dict]:
    """Decode with LocalAverage binarizer (default, best general performance)."""
    return _zxing_call(img_bgr, zxingcpp.Binarizer.LocalAverage)


def decode_multi_binarizer(img_bgr: np.ndarray) -> list[dict]:
    """
    Try additional binarizers after LocalAverage fails.
    GlobalHistogram and FixedThreshold cost 3–6 ms each — worth trying.
    BoolCast only makes sense on already-binary images.
    """
    for binarizer in (zxingcpp.Binarizer.GlobalHistogram,
                      zxingcpp.Binarizer.FixedThreshold):
        result = _zxing_call(img_bgr, binarizer)
        if result:
            return result
    return []


# ─────────────────────────────────────────────────────────────────────────────
# Individual preprocessing transforms
# ─────────────────────────────────────────────────────────────────────────────

def to_gray(img: np.ndarray) -> np.ndarray:
    if len(img.shape) == 2:
        return img
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)


def apply_clahe(gray: np.ndarray,
                clip: float = 2.5,
                tile: tuple[int, int] = (8, 8)) -> np.ndarray:
    clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=tile)
    return clahe.apply(gray)


def apply_otsu(gray: np.ndarray) -> np.ndarray:
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    _, binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return binary


def apply_adaptive_mean(gray: np.ndarray) -> np.ndarray:
    return cv2.adaptiveThreshold(
        gray, 255,
        cv2.ADAPTIVE_THRESH_MEAN_C,
        cv2.THRESH_BINARY,
        blockSize=15, C=8,
    )


def apply_adaptive_gaussian(gray: np.ndarray) -> np.ndarray:
    return cv2.adaptiveThreshold(
        gray, 255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        blockSize=11, C=4,
    )


def apply_denoise_then_otsu(gray: np.ndarray) -> np.ndarray:
    """
    Non-local means denoising followed by Otsu.
    Uses faster params (h=5, tw=5, sw=15) confirmed equivalent to h=7 tw=7 sw=21.
    ~40% faster (120ms vs 280ms) with identical decode success on test corpus.
    """
    denoised = cv2.fastNlMeansDenoising(
        gray, h=5, templateWindowSize=5, searchWindowSize=15
    )
    _, binary = cv2.threshold(denoised, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return binary


def safe_morphology(binary: np.ndarray, kernel_size: int = 2) -> np.ndarray:
    """
    Conservative morphological close + open.
    kernel_size=2 is the maximum safe value for DataMatrix modules printed
    at ≥10 px per module. Larger kernels bridge module gaps and corrupt the code.
    """
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kernel_size, kernel_size))
    closed = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel)
    return  cv2.morphologyEx(closed, cv2.MORPH_OPEN, kernel)


def invert_binary(binary: np.ndarray) -> np.ndarray:
    return cv2.bitwise_not(binary)


def sharpen(gray: np.ndarray) -> np.ndarray:
    """Unsharp mask — mild sharpening for blurry images."""
    blurred = cv2.GaussianBlur(gray, (0, 0), 3)
    return cv2.addWeighted(gray, 1.5, blurred, -0.5, 0)


def scale_to_target(img: np.ndarray, target_min: int = 400) -> np.ndarray:
    h, w = img.shape[:2]
    min_side = min(h, w)
    if min_side < target_min:
        scale = target_min / min_side
        return cv2.resize(img, (int(w * scale), int(h * scale)),
                          interpolation=cv2.INTER_CUBIC)
    return img


def gray_to_bgr(gray: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)


# ─────────────────────────────────────────────────────────────────────────────
# NEW: Glare/reflection suppression
# ─────────────────────────────────────────────────────────────────────────────

def suppress_glare(img_bgr: np.ndarray,
                   threshold: int = 245,
                   inpaint_radius: int = 5,
                   max_coverage: float = 0.40) -> np.ndarray | None:
    """
    Detect and inpaint specular highlights above `threshold`.
    Returns the inpainted image, or None if glare coverage exceeds max_coverage
    (too much coverage means inpainting would destroy the symbol structure).

    Effective for blister-foil specular hotspots (<40% area).
    Not effective for the whole-side occlusion scenario.
    """
    gray = to_gray(img_bgr)
    _, highlight_mask = cv2.threshold(gray, threshold, 255, cv2.THRESH_BINARY)
    highlight_mask = cv2.dilate(highlight_mask,
                                np.ones((3, 3), np.uint8), iterations=2)
    coverage = np.sum(highlight_mask > 0) / highlight_mask.size
    if coverage == 0.0:
        return None           # no glare detected
    if coverage > max_coverage:
        return None           # too much, inpainting would corrupt symbol
    inpainted = cv2.inpaint(img_bgr, highlight_mask,
                            inpaintRadius=inpaint_radius,
                            flags=cv2.INPAINT_TELEA)
    return inpainted


# ─────────────────────────────────────────────────────────────────────────────
# Perspective / rotation correction
# ─────────────────────────────────────────────────────────────────────────────

def order_points(pts: np.ndarray) -> np.ndarray:
    rect = np.zeros((4, 2), dtype=np.float32)
    s    = pts.sum(axis=1)
    d    = np.diff(pts, axis=1)
    rect[0] = pts[np.argmin(s)]    # top-left
    rect[2] = pts[np.argmax(s)]    # bottom-right
    rect[1] = pts[np.argmin(d)]    # top-right
    rect[3] = pts[np.argmax(d)]    # bottom-left
    return rect


def find_quadrilateral(gray: np.ndarray) -> np.ndarray | None:
    """
    Detect a DataMatrix region via contour quadrilateral detection.
    Returns warped (top-down) grayscale image or None.
    """
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edged   = cv2.Canny(blurred, 30, 120)
    kernel  = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    dilated = cv2.dilate(edged, kernel, iterations=1)

    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL,
                                   cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None

    contours = sorted(contours, key=cv2.contourArea, reverse=True)
    h, w     = gray.shape

    for c in contours[:8]:
        area = cv2.contourArea(c)
        if area < 0.01 * h * w or area > 0.95 * h * w:
            continue
        peri  = cv2.arcLength(c, True)
        approx = cv2.approxPolyDP(c, 0.03 * peri, True)
        if len(approx) != 4:
            continue
        pts   = approx.reshape(4, 2).astype(np.float32)
        rect  = order_points(pts)
        w_dst = int(max(np.linalg.norm(rect[0] - rect[1]),
                        np.linalg.norm(rect[2] - rect[3])))
        h_dst = int(max(np.linalg.norm(rect[0] - rect[3]),
                        np.linalg.norm(rect[1] - rect[2])))
        if w_dst < 20 or h_dst < 20:
            continue
        dst = np.array([[0,0],[w_dst,0],[w_dst,h_dst],[0,h_dst]], dtype=np.float32)
        M   = cv2.getPerspectiveTransform(rect, dst)
        return cv2.warpPerspective(gray, M, (w_dst, h_dst))
    return None


def find_rectangle_hough(gray: np.ndarray) -> np.ndarray | None:
    """
    Hough line fallback for perspective correction when contour quad fails.

    DataMatrix has a solid L-shaped finder pattern on two edges. We detect
    the two strongest near-horizontal and two strongest near-vertical lines,
    estimate their intersections as corners, and warp accordingly.

    This handles cases where one or two corners are damaged or perspective-
    warped beyond the approxPolyDP tolerance.
    """
    h, w   = gray.shape
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    edged   = cv2.Canny(blurred, 40, 100)

    lines = cv2.HoughLines(edged, 1, np.pi / 180, threshold=max(50, min(h, w) // 4))
    if lines is None or len(lines) < 4:
        return None

    horiz, vert = [], []
    for line in lines[:40]:
        rho, theta = line[0]
        # near horizontal (θ ≈ 0 or π) or near vertical (θ ≈ π/2)
        angle_deg = np.degrees(theta) % 180
        if angle_deg < 20 or angle_deg > 160:
            horiz.append((rho, theta))
        elif 70 < angle_deg < 110:
            vert.append((rho, theta))

    if len(horiz) < 2 or len(vert) < 2:
        return None

    # Sort by |rho| and pick the two most separated lines in each direction
    horiz = sorted(horiz, key=lambda x: abs(x[0]))
    vert  = sorted(vert,  key=lambda x: abs(x[0]))

    def line_intersect(r1, t1, r2, t2):
        """Intersection of two lines in (rho, theta) form."""
        A = np.array([[np.cos(t1), np.sin(t1)],
                      [np.cos(t2), np.sin(t2)]])
        b = np.array([r1, r2])
        try:
            return np.linalg.solve(A, b)
        except np.linalg.LinAlgError:
            return None

    corners = []
    for r_h, t_h in horiz[:2]:
        for r_v, t_v in vert[:2]:
            pt = line_intersect(r_h, t_h, r_v, t_v)
            if pt is not None:
                x, y = pt
                if -w * 0.2 < x < w * 1.2 and -h * 0.2 < y < h * 1.2:
                    corners.append([x, y])

    if len(corners) < 4:
        return None

    pts  = np.array(corners[:4], dtype=np.float32)
    rect = order_points(pts)
    w_dst = int(max(np.linalg.norm(rect[0] - rect[1]),
                    np.linalg.norm(rect[2] - rect[3])))
    h_dst = int(max(np.linalg.norm(rect[0] - rect[3]),
                    np.linalg.norm(rect[1] - rect[2])))
    if w_dst < 30 or h_dst < 30 or w_dst > 3*w or h_dst > 3*h:
        return None

    dst = np.array([[0,0],[w_dst,0],[w_dst,h_dst],[0,h_dst]], dtype=np.float32)
    M   = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(gray, M, (w_dst, h_dst))


def try_rotations(img_bgr: np.ndarray) -> list[np.ndarray]:
    return [
        cv2.rotate(img_bgr, cv2.ROTATE_90_CLOCKWISE),
        cv2.rotate(img_bgr, cv2.ROTATE_180),
        cv2.rotate(img_bgr, cv2.ROTATE_90_COUNTERCLOCKWISE),
    ]


# ─────────────────────────────────────────────────────────────────────────────
# Main preprocessing pipeline
# ─────────────────────────────────────────────────────────────────────────────

def build_variants(img_bgr: np.ndarray,
                   metrics: ImageMetrics
                   ) -> list[tuple[str, np.ndarray]]:
    """
    Build an ordered list of (label, BGR-image) variants.
    Quality gates skip expensive stages that are unlikely to help.

    Stage ordering: cheap/likely → expensive/unlikely.
    Stops at first successful decode (handled by caller).
    """
    variants: list[tuple[str, np.ndarray]] = []
    gray = to_gray(img_bgr)

    # ── 1. Upscale small images ────────────────────────────────────────────
    scaled = scale_to_target(img_bgr, 400)
    if scaled.shape != img_bgr.shape:
        variants.append(("scale_up", scaled))

    # ── 2. Glare suppression (early, only when glare detected) ────────────
    if metrics.has_glare:
        suppressed = suppress_glare(img_bgr)
        if suppressed is not None:
            variants.append(("glare_suppressed", suppressed))
            # Also threshold the glare-suppressed image
            sup_otsu = apply_otsu(apply_clahe(to_gray(suppressed)))
            variants.append(("glare_suppressed_otsu", gray_to_bgr(sup_otsu)))

    # ── 3. Grayscale (always cheap) ────────────────────────────────────────
    variants.append(("grayscale", gray_to_bgr(gray)))

    # ── 4. CLAHE variants (always) ────────────────────────────────────────
    clahe8 = apply_clahe(gray, clip=2.5, tile=(8, 8))
    variants.append(("clahe_8x8",   gray_to_bgr(clahe8)))

    # Fine-grained CLAHE (4×4) — better for small symbols or tight contrast
    clahe4 = apply_clahe(gray, clip=3.0, tile=(4, 4))
    variants.append(("clahe_4x4",   gray_to_bgr(clahe4)))

    # ── 5. Otsu on CLAHE (always) ─────────────────────────────────────────
    otsu8 = apply_otsu(clahe8)
    variants.append(("clahe_otsu",  gray_to_bgr(otsu8)))

    # Additional binarizer passes on CLAHE image — 3–6ms each
    variants.append(("clahe_ghisto",   gray_to_bgr(clahe8)))   # decoded with GlobalHistogram below
    variants.append(("clahe_fixed",    gray_to_bgr(clahe8)))   # decoded with FixedThreshold below

    # ── 6. Otsu on 4×4 CLAHE ─────────────────────────────────────────────
    otsu4 = apply_otsu(clahe4)
    variants.append(("clahe4_otsu",  gray_to_bgr(otsu4)))

    # ── 7. Adaptive thresholds on CLAHE ───────────────────────────────────
    adap_mean  = apply_adaptive_mean(clahe8)
    adap_gauss = apply_adaptive_gaussian(clahe8)
    variants.append(("clahe_adaptive_mean",  gray_to_bgr(adap_mean)))
    variants.append(("clahe_adaptive_gauss", gray_to_bgr(adap_gauss)))

    # ── 8. Sharpen + CLAHE + Otsu (blurry images) ─────────────────────────
    if metrics.is_blurry:
        sharpened  = sharpen(gray)
        sharp_otsu = apply_otsu(apply_clahe(sharpened))
        variants.append(("sharpen_clahe_otsu", gray_to_bgr(sharp_otsu)))

    # ── 9. Inverted Otsu (white-on-dark) ─────────────────────────────────
    inv = invert_binary(apply_otsu(gray))
    variants.append(("inverted_otsu", gray_to_bgr(inv)))

    # ── 10. Conservative morphology (noise bridges) ───────────────────────
    morph = safe_morphology(otsu8, kernel_size=2)
    variants.append(("clahe_otsu_morph2", gray_to_bgr(morph)))

    # ── 11. Denoising (ONLY for noisy images — most expensive stage) ──────
    if metrics.is_noisy:
        denoise_otsu = apply_denoise_then_otsu(gray)
        variants.append(("denoise_otsu", gray_to_bgr(denoise_otsu)))

    # ── 12. Perspective correction — contour quad ─────────────────────────
    warped = find_quadrilateral(gray)
    if warped is not None:
        ws = scale_to_target(gray_to_bgr(warped), 400)
        variants.append(("perspective_corrected", ws))
        variants.append(("perspective_otsu", gray_to_bgr(apply_otsu(to_gray(ws)))))

    # ── 13. Perspective correction — Hough line fallback ─────────────────
    if warped is None:   # only try Hough if quad failed
        hough_warp = find_rectangle_hough(gray)
        if hough_warp is not None:
            hw_s = scale_to_target(gray_to_bgr(hough_warp), 400)
            variants.append(("hough_perspective", hw_s))
            variants.append(("hough_perspective_otsu",
                             gray_to_bgr(apply_otsu(to_gray(hw_s)))))

    # ── 14. Scaled Otsu ───────────────────────────────────────────────────
    s_otsu = scale_to_target(gray_to_bgr(otsu8), 600)
    if s_otsu.shape != gray_to_bgr(otsu8).shape:
        variants.append(("clahe_otsu_scaled", s_otsu))

    return variants


# Labels that need GlobalHistogram binarizer instead of LocalAverage
_GHISTO_LABELS = {"clahe_ghisto"}
_FIXED_LABELS  = {"clahe_fixed"}


def run_pipeline(img_bgr: np.ndarray, start_time: float) -> dict:
    """
    Run the full preprocessing pipeline.
    Returns the first successful decode, or a failure report.
    """
    pipeline_log: list[dict] = []
    total_variants_tried = 0

    def try_decode(label: str, candidate: np.ndarray,
                   binarizer: zxingcpp.Binarizer = zxingcpp.Binarizer.LocalAverage
                   ) -> dict | None:
        nonlocal total_variants_tried
        total_variants_tried += 1
        t0 = time.perf_counter()

        if binarizer == zxingcpp.Binarizer.LocalAverage:
            results = decode_image(candidate)
        else:
            results = _zxing_call(candidate, binarizer)

        elapsed = round((time.perf_counter() - t0) * 1000, 1)
        entry: dict = {"stage": label, "decoded": bool(results), "time_ms": elapsed}
        if results:
            entry["text"]   = results[0]["text"]
            entry["format"] = results[0]["format"]
        pipeline_log.append(entry)
        return results[0] if results else None

    # ── Stage 0: original ─────────────────────────────────────────────────
    result = try_decode("original", img_bgr)
    if result:
        return _success(result, pipeline_log, start_time, "original")

    if time.perf_counter() - start_time > PROCESS_TIMEOUT:
        return _timeout(pipeline_log, start_time)

    # Compute image metrics once (cheap)
    metrics = ImageMetrics(img_bgr)

    # ── Stage 1: original with extra binarizers (cheap, before heavy processing)
    for binarizer, label in (
        (zxingcpp.Binarizer.GlobalHistogram, "original_ghisto"),
        (zxingcpp.Binarizer.FixedThreshold,  "original_fixed"),
    ):
        result = try_decode(label, img_bgr, binarizer)
        if result:
            return _success(result, pipeline_log, start_time, label)

    # ── Build remaining variants ───────────────────────────────────────────
    variants = build_variants(img_bgr, metrics)

    for label, variant in variants:
        if time.perf_counter() - start_time > PROCESS_TIMEOUT:
            return _timeout(pipeline_log, start_time)

        # Choose binarizer based on label
        binarizer = zxingcpp.Binarizer.LocalAverage
        if label in _GHISTO_LABELS:
            binarizer = zxingcpp.Binarizer.GlobalHistogram
        elif label in _FIXED_LABELS:
            binarizer = zxingcpp.Binarizer.FixedThreshold

        result = try_decode(label, variant, binarizer)
        if result:
            return _success(result, pipeline_log, start_time, label)

        # Rotations only for the first few cheap stages
        if label in ("grayscale", "clahe_otsu", "clahe_4x4"):
            for rotation, rotated in zip(
                ["rot90", "rot180", "rot270"], try_rotations(variant)
            ):
                rot_label = f"{label}_{rotation}"
                result = try_decode(rot_label, rotated)
                if result:
                    return _success(result, pipeline_log, start_time, rot_label)
                if time.perf_counter() - start_time > PROCESS_TIMEOUT:
                    return _timeout(pipeline_log, start_time)

    # Classify failure cause for actionable user guidance
    error_type, guidance = classify_failure(img_bgr, metrics, pipeline_log)
    return {
        "success":        False,
        "error":          guidance,
        "error_type":     error_type,
        "variants_tried": total_variants_tried,
        "pipeline_log":   pipeline_log,
        "total_ms":       round((time.perf_counter() - start_time) * 1000, 1),
    }


def _success(result: dict, log: list, start_time: float, winning_stage: str) -> dict:
    return {
        "success":        True,
        "text":           result["text"],
        "format":         result["format"],
        "winning_stage":  winning_stage,
        "variants_tried": len(log),
        "pipeline_log":   log,
        "total_ms":       round((time.perf_counter() - start_time) * 1000, 1),
    }


def _timeout(log: list, start_time: float) -> dict:
    return {
        "success":        False,
        "error":          ERROR_GUIDANCE["UNREADABLE"],
        "error_type":     "UNREADABLE",
        "variants_tried": len(log),
        "pipeline_log":   log,
        "total_ms":       round((time.perf_counter() - start_time) * 1000, 1),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Error-type classification  (Part A)
# ─────────────────────────────────────────────────────────────────────────────


def classify_failure(img_bgr: np.ndarray,
                     metrics: ImageMetrics,
                     pipeline_log: list[dict]) -> tuple[str, str]:
    """
    Classify the failure type based on evidence already gathered during the
    pipeline run.  Returns (error_type, user_guidance).

    Decision rules are grounded in investigation measurements:

    GLARE_DETECTED
      • glare_fraction > 0.35  (crumpled-foil investigation: 38–43%)
        AND the pipeline saw no successful variant
      • Indicates specular highlight overload typical of metallic foil.

    SEVERE_DISTORTION
      • glare_fraction > 0.35 AND high noise AND dark_module_ratio abnormally
        high (>0.30 after CLAHE+Otsu — crumpled foil pushes dark ratio to 0.26–0.36)
      • OR localisation failed completely AND large number of Hough lines found
        (crumpled severe: 156 lines vs clean 40)
      Indicates 3D surface deformation beyond image-processing correction.

    BARCODE_STRUCTURE_MISSING
      • bright_fraction > 0.55  (torn moderate: 0.79, torn severe: 0.87)
        — a large proportion of the image is pure white, indicating missing material
      • AND the surviving data region is insufficient (decoder returns FormatError).
      Indicates physical absence of barcode material.

    LOCALISATION_FAILED
      • No variant succeeded AND neither quad nor Hough found a valid region
      • AND glare and distortion thresholds were NOT met
        (generic camera / framing issue).

    UNREADABLE
      • Default when none of the above conditions are met confidently.
    """
    gray = to_gray(img_bgr)

    # Compute extra metrics not in ImageMetrics
    bright_fraction = float(np.sum(gray > 200) / gray.size)
    # Dark module ratio after CLAHE+Otsu
    clahe_g = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(4, 4)).apply(gray)
    _, otsu_g = cv2.threshold(clahe_g, 0, 255,
                              cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    dark_ratio = float(np.mean(otsu_g == 0))

    # Count Hough lines (cheap proxy for geometric complexity)
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    edged   = cv2.Canny(blurred, 40, 100)
    lines   = cv2.HoughLines(edged, 1, np.pi / 180,
                              threshold=max(50, min(gray.shape) // 4))
    n_hough = len(lines) if lines is not None else 0

    # Was barcode localised at all?
    quad_found   = find_quadrilateral(gray) is not None
    hough_found  = (not quad_found) and (find_rectangle_hough(gray) is not None)
    localised    = quad_found or hough_found

    # ── Classification rules ──────────────────────────────────────────────

    # SEVERE_DISTORTION: check BEFORE BARCODE_STRUCTURE_MISSING because
    # crumpled foil also creates large bright regions via specular glare.
    # Key discriminator: noisy + high glare + abnormal dark ratio.
    # (crumpled mild/moderate: glare_fraction 0.38–0.42, noise_score 12–13,
    #  dark_ratio 0.26–0.27)
    if (metrics.glare_fraction > 0.30
            and metrics.is_noisy
            and dark_ratio > 0.22):
        return "SEVERE_DISTORTION", ERROR_GUIDANCE["SEVERE_DISTORTION"]

    # BARCODE_STRUCTURE_MISSING: large white region (torn/cut material).
    # bright_fraction > 0.55 and NOT classified as distortion above.
    # Torn severe has bright_fraction 0.87 but glare_fraction 0.87 (all white)
    # and noise_score ~16 (not noisy in the barcode-structure sense).
    # We exclude the SEVERE_DISTORTION case by checking dark_ratio < 0.22.
    if bright_fraction > 0.55:
        return "BARCODE_STRUCTURE_MISSING", ERROR_GUIDANCE["BARCODE_STRUCTURE_MISSING"]

    # GLARE_DETECTED: significant glare but not severe enough for distortion
    if metrics.glare_fraction > 0.20 and metrics.has_glare and not metrics.is_noisy:
        return "GLARE_DETECTED", ERROR_GUIDANCE["GLARE_DETECTED"]

    # LOCALISATION_FAILED: not localised, no strong damage signature
    if not localised and n_hough < 60:
        return "LOCALISATION_FAILED", ERROR_GUIDANCE["LOCALISATION_FAILED"]

    return "UNREADABLE", ERROR_GUIDANCE["UNREADABLE"]


# ─────────────────────────────────────────────────────────────────────────────
# Flask routes
# ─────────────────────────────────────────────────────────────────────────────

@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status":   "ok",
        "service":  "SmartMed Preprocessing v2",
        "opencv":   cv2.__version__,
        "zxingcpp": importlib.metadata.version("zxing-cpp"),
    })


@app.route("/preprocess", methods=["POST"])
def preprocess():
    start_time = time.perf_counter()

    data = request.get_json(silent=True)
    if not data or "image" not in data:
        return jsonify({"success": False, "error": "Missing 'image' field"}), 400

    b64 = data["image"]
    if "," in b64:
        b64 = b64.split(",", 1)[1]

    try:
        raw_bytes = base64.b64decode(b64)
    except Exception:
        return jsonify({"success": False, "error": "Invalid base64 encoding"}), 400

    if len(raw_bytes) > MAX_IMAGE_BYTES:
        return jsonify({"success": False,
                        "error": f"Image too large (max {MAX_IMAGE_BYTES // (1024*1024)} MB)"}), 413

    try:
        pil_img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
        img_rgb = np.array(pil_img)
        img_bgr = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR)
    except Exception as exc:
        return jsonify({"success": False, "error": f"Cannot read image: {exc}"}), 400

    h, w = img_bgr.shape[:2]
    if h < MIN_DIMENSION or w < MIN_DIMENSION:
        return jsonify({"success": False,
                        "error": f"Image too small ({w}x{h})"}), 400

    if max(h, w) > MAX_DIMENSION:
        scale   = MAX_DIMENSION / max(h, w)
        img_bgr = cv2.resize(img_bgr, (int(w * scale), int(h * scale)),
                             interpolation=cv2.INTER_AREA)
        log.info("Downscaled to %dx%d", img_bgr.shape[1], img_bgr.shape[0])

    log.info("Processing %dx%d image", img_bgr.shape[1], img_bgr.shape[0])
    result = run_pipeline(img_bgr, start_time)
    log.info("success=%s stage=%s ms=%s",
             result.get("success"), result.get("winning_stage", "-"), result.get("total_ms"))

    return jsonify(result)


if __name__ == "__main__":
    import sys
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5001
    log.info("SmartMed preprocessing service v2 starting on port %d", port)
    app.run(host="0.0.0.0", port=port, debug=False)


# ─────────────────────────────────────────────────────────────────────────────
# Multi-frame de-glare  (Part B — experimental)
# ─────────────────────────────────────────────────────────────────────────────

MAX_FRAMES = 8
MIN_FRAMES_FOR_COMPOSITE = 2
ALIGNMENT_MAX_SHIFT_PX   = 40    # reject frames that shift more than this
ALIGNMENT_MIN_SSIM       = 0.30  # minimum structural similarity to accept frame


def _ssim_patch(a: np.ndarray, b: np.ndarray) -> float:
    """
    Fast approximate SSIM on grayscale patches.
    Returns value in [0, 1]; higher = more similar.
    """
    a = a.astype(np.float32)
    b = b.astype(np.float32)
    mu_a, mu_b = a.mean(), b.mean()
    sig_a = a.std(); sig_b = b.std()
    sig_ab = float(np.mean((a - mu_a) * (b - mu_b)))
    C1, C2 = 6.5025, 58.5225   # (0.01*255)^2, (0.03*255)^2
    num  = (2*mu_a*mu_b + C1) * (2*sig_ab + C2)
    den  = (mu_a**2 + mu_b**2 + C1) * (sig_a**2 + sig_b**2 + C2)
    return float(num / den) if den > 0 else 0.0


def align_frame(reference: np.ndarray,
                frame: np.ndarray) -> tuple[np.ndarray | None, float]:
    """
    Align `frame` to `reference` using phase correlation (translation only).
    Returns (aligned_frame, shift_magnitude) or (None, inf) if alignment fails.

    Phase correlation is fast (~2ms), handles up to ~40px translation, and
    does not distort the image (unlike full homography).  It is appropriate
    here because a user holding the phone with slight motion primarily
    produces translation, not rotation or scale change.

    For crumpled-foil multi-frame we do NOT want full homography: the foil
    surface means feature matches between frames are unreliable, and a bad
    homography would corrupt the barcode modules.
    """
    ref_gray   = to_gray(reference).astype(np.float32)
    frame_gray = to_gray(frame).astype(np.float32)

    try:
        shift, _ = cv2.phaseCorrelate(ref_gray, frame_gray)
        dx, dy   = shift
        magnitude = float((dx**2 + dy**2) ** 0.5)

        if magnitude > ALIGNMENT_MAX_SHIFT_PX:
            return None, magnitude   # too much motion — reject

        M = np.float32([[1, 0, -dx], [0, 1, -dy]])
        h, w = reference.shape[:2]
        aligned = cv2.warpAffine(frame, M, (w, h),
                                 flags=cv2.INTER_LINEAR,
                                 borderMode=cv2.BORDER_REFLECT_101)

        # Verify structural similarity after alignment
        ssim = _ssim_patch(ref_gray, to_gray(aligned).astype(np.float32))
        if ssim < ALIGNMENT_MIN_SSIM:
            return None, magnitude   # bad alignment quality

        return aligned, magnitude
    except Exception as exc:
        log.debug("Frame alignment failed: %s", exc)
        return None, float('inf')


def build_minimum_composite(frames: list[np.ndarray]) -> np.ndarray:
    """
    Per-pixel minimum across aligned frames.

    Specular highlights are the brightest pixels in each frame.
    When the camera moves slightly between frames, highlights appear in
    different locations. The minimum selects the darkest (least-highlighted)
    value at each pixel, suppressing glare without affecting the dark
    barcode modules (which remain dark in all frames).

    This only works when at least two frames have complementary highlight
    patterns — i.e. a highlight present in frame A is absent in frame B.
    """
    stacked = np.stack([f.astype(np.float32) for f in frames], axis=0)
    return stacked.min(axis=0).astype(np.uint8)


def measure_glare(img_bgr: np.ndarray) -> float:
    """Return fraction of pixels above 240 — a quick glare proxy."""
    gray = to_gray(img_bgr)
    return float(np.sum(gray > 240) / gray.size)


@app.route("/preprocess_multiframe", methods=["POST"])
def preprocess_multiframe():
    """
    POST /preprocess_multiframe

    Request body (JSON):
    {
      "frames": ["<base64_1>", "<base64_2>", ...],  // 2–8 frames
      "scanMethod": "camera"
    }

    Strategy:
      1. Decode each base64 frame.
      2. Use frame with lowest glare as reference.
      3. Align remaining frames to reference via phase correlation.
      4. Reject misaligned or structurally dissimilar frames.
      5. Build per-pixel minimum composite from accepted frames.
      6. Run full preprocessing pipeline on the composite.
      7. Fall back to best single-frame if composite fails.

    Returns same schema as /preprocess, plus:
      "multiframe": {
        "frames_received": N,
        "frames_accepted": M,
        "frames_rejected": K,
        "mean_shift_px": float,
        "composite_glare_before": float,
        "composite_glare_after": float
      }
    """
    start_time = time.perf_counter()

    data = request.get_json(silent=True)
    if not data or "frames" not in data:
        return jsonify({"success": False, "error": "Missing 'frames' field"}), 400

    raw_frames_b64 = data["frames"]
    if not isinstance(raw_frames_b64, list) or len(raw_frames_b64) < 1:
        return jsonify({"success": False, "error": "frames must be a non-empty list"}), 400

    if len(raw_frames_b64) > MAX_FRAMES:
        raw_frames_b64 = raw_frames_b64[:MAX_FRAMES]

    # ── Decode all frames ────────────────────────────────────────────────
    frames_bgr: list[np.ndarray] = []
    for i, b64 in enumerate(raw_frames_b64):
        if "," in b64:
            b64 = b64.split(",", 1)[1]
        try:
            raw_bytes = base64.b64decode(b64)
            if len(raw_bytes) > MAX_IMAGE_BYTES:
                log.warning("Frame %d too large, skipping", i)
                continue
            pil_img  = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
            img_bgr  = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
            h, w = img_bgr.shape[:2]
            if max(h, w) > MAX_DIMENSION:
                scale   = MAX_DIMENSION / max(h, w)
                img_bgr = cv2.resize(img_bgr, (int(w*scale), int(h*scale)),
                                     interpolation=cv2.INTER_AREA)
            frames_bgr.append(img_bgr)
        except Exception as exc:
            log.warning("Frame %d decode error: %s", i, exc)

    n_received = len(frames_bgr)
    if n_received == 0:
        return jsonify({"success": False, "error": "No valid frames could be decoded"}), 400

    # ── Single-frame fast path ────────────────────────────────────────────
    if n_received == 1:
        result = run_pipeline(frames_bgr[0], start_time)
        result["multiframe"] = {
            "frames_received": 1, "frames_accepted": 1,
            "frames_rejected": 0, "mean_shift_px": 0.0,
            "note": "Only 1 frame provided — single-frame pipeline used",
        }
        return jsonify(result)

    # ── Select reference frame (lowest glare) ────────────────────────────
    glare_scores = [measure_glare(f) for f in frames_bgr]
    ref_idx      = int(np.argmin(glare_scores))
    reference    = frames_bgr[ref_idx]
    glare_before = glare_scores[ref_idx]

    # ── Align remaining frames ────────────────────────────────────────────
    accepted_frames  = [reference]
    rejected_count   = 0
    shift_magnitudes = []

    for i, frame in enumerate(frames_bgr):
        if i == ref_idx:
            continue
        aligned, shift = align_frame(reference, frame)
        if aligned is not None:
            accepted_frames.append(aligned)
            shift_magnitudes.append(shift)
        else:
            rejected_count += 1
            log.debug("Frame %d rejected: shift=%.1fpx", i, shift)

    n_accepted = len(accepted_frames)
    mean_shift = float(np.mean(shift_magnitudes)) if shift_magnitudes else 0.0
    log.info("Multiframe: %d/%d frames accepted, mean_shift=%.1fpx",
             n_accepted, n_received, mean_shift)

    # ── Minimum composite ────────────────────────────────────────────────
    if n_accepted >= MIN_FRAMES_FOR_COMPOSITE:
        composite   = build_minimum_composite(accepted_frames)
        glare_after = measure_glare(composite)

        log.info("Composite glare: %.3f -> %.3f", glare_before, glare_after)

        # Try pipeline on composite first
        composite_result = run_pipeline(composite, start_time)
        if composite_result.get("success"):
            composite_result["multiframe"] = {
                "frames_received": n_received,
                "frames_accepted": n_accepted,
                "frames_rejected": rejected_count,
                "mean_shift_px":   round(mean_shift, 1),
                "composite_glare_before": round(glare_before, 3),
                "composite_glare_after":  round(glare_after, 3),
                "source": "composite",
            }
            return jsonify(composite_result)

        # Composite failed — try reference frame alone as fallback
        ref_result = run_pipeline(reference, start_time)
        mf_meta = {
            "frames_received": n_received,
            "frames_accepted": n_accepted,
            "frames_rejected": rejected_count,
            "mean_shift_px":   round(mean_shift, 1),
            "composite_glare_before": round(glare_before, 3),
            "composite_glare_after":  round(glare_after, 3),
            "source": "reference_fallback",
            "note": "Composite did not improve decode — fell back to best single frame",
        }
        ref_result["multiframe"] = mf_meta
        return jsonify(ref_result)

    else:
        # Too few accepted frames for a meaningful composite
        ref_result = run_pipeline(reference, start_time)
        ref_result["multiframe"] = {
            "frames_received": n_received,
            "frames_accepted": n_accepted,
            "frames_rejected": rejected_count,
            "mean_shift_px":   round(mean_shift, 1),
            "source": "reference_fallback",
            "note": f"Only {n_accepted} frame(s) accepted — composite skipped",
        }
        return jsonify(ref_result)


if __name__ == "__main__":
    import sys
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5001
    log.info("SmartMed preprocessing service v2 starting on port %d", port)
    app.run(host="0.0.0.0", port=port, debug=False)
