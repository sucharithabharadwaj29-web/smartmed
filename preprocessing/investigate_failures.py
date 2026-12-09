"""
Targeted investigation of two specific failure scenarios:

  1. Crumpled blister foil
  2. Torn barcode label (beyond the 15% torn variants that pass)

For each image the script records:
  - Image dimensions
  - Barcode localisation success/failure
  - Estimated barcode boundaries
  - Perspective distortion metrics
  - Image-quality metrics (blur, noise, contrast, glare)
  - Each preprocessing variant attempted + result
  - Stage at which decoding fails

No existing code is modified.
No barcode data is fabricated.
"""

import sys, os, time, math, json
import cv2
import numpy as np
import zxingcpp
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
from preprocess_service import (
    decode_image, run_pipeline, to_gray, apply_clahe, apply_otsu,
    apply_adaptive_gaussian, apply_denoise_then_otsu, sharpen,
    suppress_glare, find_quadrilateral, find_rectangle_hough,
    ImageMetrics, _zxing_call, scale_to_target, gray_to_bgr,
    apply_adaptive_mean, safe_morphology, invert_binary,
)

SRC = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')
OUT = os.path.join(os.path.dirname(__file__), 'investigation_outputs')
os.makedirs(OUT, exist_ok=True)

# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def load_bgr(path: str) -> np.ndarray:
    return cv2.cvtColor(np.array(Image.open(path).convert('RGB')), cv2.COLOR_RGB2BGR)

def save_bgr(img: np.ndarray, name: str) -> str:
    path = os.path.join(OUT, name)
    cv2.imwrite(path, img)
    return path

def decode_all_binarizers(img_bgr: np.ndarray) -> dict:
    """Try all four zxingcpp binarizers and return results."""
    results = {}
    for b, label in [
        (zxingcpp.Binarizer.LocalAverage,   'LocalAverage'),
        (zxingcpp.Binarizer.GlobalHistogram, 'GlobalHistogram'),
        (zxingcpp.Binarizer.FixedThreshold,  'FixedThreshold'),
        (zxingcpp.Binarizer.BoolCast,        'BoolCast'),
    ]:
        t0 = time.perf_counter()
        r = _zxing_call(img_bgr, b)
        ms = round((time.perf_counter() - t0) * 1000, 1)
        results[label] = {
            'success': bool(r),
            'text': r[0]['text'][:40] if r else None,
            'ms': ms,
        }
    return results

def compute_perspective_distortion(img_bgr: np.ndarray) -> dict:
    """
    Attempt to find the DataMatrix and measure perspective distortion.
    Returns corner positions, side-length ratios, and angle skew.
    """
    gray = to_gray(img_bgr)

    # Try zxingcpp first — it gives exact corners
    try:
        raw = zxingcpp.read_barcodes(
            img_bgr, formats=zxingcpp.BarcodeFormat.All,
            try_rotate=True, try_invert=True,
        )
        if raw and raw[0].valid:
            pos  = raw[0].position
            pts  = [(pos.top_left.x, pos.top_left.y),
                    (pos.top_right.x, pos.top_right.y),
                    (pos.bottom_right.x, pos.bottom_right.y),
                    (pos.bottom_left.x, pos.bottom_left.y)]
            tl, tr, br, bl = pts
            top   = math.sqrt((tr[0]-tl[0])**2 + (tr[1]-tl[1])**2)
            bot   = math.sqrt((br[0]-bl[0])**2 + (br[1]-bl[1])**2)
            left  = math.sqrt((bl[0]-tl[0])**2 + (bl[1]-tl[1])**2)
            right = math.sqrt((br[0]-tr[0])**2 + (br[1]-tr[1])**2)
            angle = math.degrees(math.atan2(tr[1]-tl[1], tr[0]-tl[0]))
            # Parallelism score: 0 = perfect square, higher = more distorted
            skew_h = abs(top - bot) / max(top, bot)
            skew_v = abs(left - right) / max(left, right)
            return {
                'localised': True,
                'method': 'zxingcpp_corners',
                'corners': pts,
                'side_top': round(top, 1),
                'side_bot': round(bot, 1),
                'side_left': round(left, 1),
                'side_right': round(right, 1),
                'angle_deg': round(angle, 2),
                'skew_horizontal': round(skew_h, 4),
                'skew_vertical': round(skew_v, 4),
            }
    except Exception:
        pass

    # Fallback: contour quad detection
    warped = find_quadrilateral(gray)
    if warped is not None:
        return {
            'localised': True,
            'method': 'contour_quad',
            'warped_shape': list(warped.shape[:2]),
        }

    # Fallback: Hough lines
    hough = find_rectangle_hough(gray)
    if hough is not None:
        return {
            'localised': True,
            'method': 'hough_lines',
            'warped_shape': list(hough.shape[:2]),
        }

    return {'localised': False, 'method': 'none'}

def image_quality_report(img_bgr: np.ndarray) -> dict:
    """Detailed image quality metrics."""
    gray   = to_gray(img_bgr)
    m      = ImageMetrics(img_bgr)
    # Additional: local variance map (high local variance = module edges present)
    kernel = np.ones((9, 9), np.float32) / 81
    mean2  = cv2.filter2D(gray.astype(np.float32) ** 2, -1, kernel)
    mean_f = cv2.filter2D(gray.astype(np.float32), -1, kernel)
    local_var = mean2 - mean_f ** 2
    # Bright region analysis
    _, bright_mask = cv2.threshold(gray, 230, 255, cv2.THRESH_BINARY)
    bright_frac = float(np.sum(bright_mask > 0) / gray.size)
    # Dark region analysis
    _, dark_mask  = cv2.threshold(gray, 60, 255, cv2.THRESH_BINARY_INV)
    dark_frac = float(np.sum(dark_mask > 0) / gray.size)
    return {
        'mean_intensity': round(m.mean_intensity, 1),
        'contrast_std': round(m.contrast, 1),
        'blur_laplacian': round(m.blur_score, 1),
        'noise_score': round(m.noise_score, 1),
        'glare_fraction': round(m.glare_fraction, 4),
        'bright_fraction': round(bright_frac, 4),
        'dark_fraction': round(dark_frac, 4),
        'local_variance_mean': round(float(local_var.mean()), 1),
        'is_blurry': m.is_blurry,
        'is_noisy': m.is_noisy,
        'has_glare': m.has_glare,
    }

def probe_all_variants(img_bgr: np.ndarray, label: str) -> list[dict]:
    """
    Run every preprocessing variant individually and log the result.
    Does NOT stop at first success — records ALL outcomes for analysis.
    """
    gray    = to_gray(img_bgr)
    clahe8  = apply_clahe(gray, 2.5, (8, 8))
    clahe4  = apply_clahe(gray, 3.0, (4, 4))
    otsu8   = apply_otsu(clahe8)
    otsu4   = apply_otsu(clahe4)
    sharpened = sharpen(gray)

    variants = [
        ('original',           img_bgr),
        ('grayscale',          gray_to_bgr(gray)),
        ('clahe_8x8',          gray_to_bgr(clahe8)),
        ('clahe_4x4',          gray_to_bgr(clahe4)),
        ('clahe_otsu',         gray_to_bgr(otsu8)),
        ('clahe4_otsu',        gray_to_bgr(otsu4)),
        ('adaptive_mean',      gray_to_bgr(apply_adaptive_mean(clahe8))),
        ('adaptive_gauss',     gray_to_bgr(apply_adaptive_gaussian(clahe8))),
        ('sharpen_clahe_otsu', gray_to_bgr(apply_otsu(apply_clahe(sharpened)))),
        ('inverted_otsu',      gray_to_bgr(invert_binary(apply_otsu(gray)))),
        ('morph2',             gray_to_bgr(safe_morphology(otsu8, 2))),
        ('denoise_otsu',       gray_to_bgr(apply_denoise_then_otsu(gray))),
    ]

    # Glare suppression
    suppressed = suppress_glare(img_bgr)
    if suppressed is not None:
        variants.append(('glare_suppressed', suppressed))
        variants.append(('glare_suppressed_otsu',
                         gray_to_bgr(apply_otsu(apply_clahe(to_gray(suppressed))))))

    # Perspective correction
    warped = find_quadrilateral(gray)
    if warped is not None:
        ws = scale_to_target(gray_to_bgr(warped), 400)
        variants.append(('perspective_quad', ws))
        variants.append(('perspective_quad_otsu',
                         gray_to_bgr(apply_otsu(to_gray(ws)))))

    hough = find_rectangle_hough(gray)
    if hough is not None:
        hs = scale_to_target(gray_to_bgr(hough), 400)
        variants.append(('perspective_hough', hs))
        variants.append(('perspective_hough_otsu',
                         gray_to_bgr(apply_otsu(to_gray(hs)))))

    # 2× upscale of key variants
    for base_label in ['clahe_otsu', 'denoise_otsu']:
        for vl, vi in variants:
            if vl == base_label:
                up = cv2.resize(vi, (vi.shape[1]*2, vi.shape[0]*2), interpolation=cv2.INTER_CUBIC)
                variants.append((base_label + '_2x', up))
                break

    log = []
    for vl, vi in variants:
        t0 = time.perf_counter()
        r  = decode_all_binarizers(vi)
        ms = round((time.perf_counter() - t0) * 1000, 1)
        any_success = any(v['success'] for v in r.values())
        entry = {
            'variant': vl,
            'shape': list(vi.shape[:2]),
            'any_success': any_success,
            'total_ms': ms,
            'binarizers': r,
        }
        if any_success:
            for b, rv in r.items():
                if rv['success']:
                    entry['first_success_binarizer'] = b
                    entry['decoded_text'] = rv['text']
                    break
        log.append(entry)
        status = 'PASS [%s] %s' % (entry.get('first_success_binarizer',''), entry.get('decoded_text','')[:30]) if any_success else 'FAIL'
        print('    %-35s %s  (%dms)' % (vl, status, ms))

    return log

# ─────────────────────────────────────────────────────────────────────────────
# Damage generators
# ─────────────────────────────────────────────────────────────────────────────

def make_crumpled_foil(img_bgr: np.ndarray, severity: str = 'moderate') -> np.ndarray:
    """
    Simulate crumpled metallic blister foil.

    Physical effect: crumpling creates a 3D surface with:
      - Random perspective micro-distortions in localised regions
      - Specular highlight streaks along fold ridges
      - Dark valleys in compressed fold regions
      - Local blurring where the surface is angled away from the camera
      - Non-uniform illumination matching the fold geometry

    Severity levels:
      'mild'     — slight crumpling, folds < 5% of image
      'moderate' — visible crumpling, folds 5–15%, some specular streaks
      'severe'   — heavy crumpling, large-radius distortions, partial unreadable
    """
    rng  = np.random.RandomState(37)
    h, w = img_bgr.shape[:2]
    result = img_bgr.astype(np.float32).copy()

    if severity == 'mild':
        n_folds, max_amp, max_width = 3,  0.04, 0.08
    elif severity == 'moderate':
        n_folds, max_amp, max_width = 6,  0.10, 0.18
    else:  # severe
        n_folds, max_amp, max_width = 10, 0.20, 0.30

    # 1. Geometric distortion via sinusoidal displacement field
    # This displaces pixels to simulate the curved surface
    map_x = np.tile(np.arange(w, dtype=np.float32), (h, 1))
    map_y = np.tile(np.arange(h, dtype=np.float32).reshape(-1, 1), (1, w))

    for _ in range(n_folds):
        # Random fold axis (horizontal or diagonal)
        angle  = rng.uniform(0, 180)
        cx     = rng.uniform(0.1, 0.9) * w
        cy     = rng.uniform(0.1, 0.9) * h
        amp    = rng.uniform(0.02, max_amp) * w
        width  = rng.uniform(0.05, max_width) * w

        # Distance from fold axis
        angle_rad = np.radians(angle)
        Y, X = np.mgrid[:h, :w]
        dist = (X - cx) * np.cos(angle_rad) + (Y - cy) * np.sin(angle_rad)
        # Gaussian-shaped displacement perpendicular to fold axis
        disp = amp * np.exp(-(dist ** 2) / (2 * width ** 2))
        map_x += disp * np.sin(angle_rad)
        map_y += disp * np.cos(angle_rad)

    distorted = cv2.remap(img_bgr, map_x, map_y,
                          interpolation=cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_REFLECT_101)

    # 2. Non-uniform illumination matching fold ridges
    illum = np.ones((h, w), dtype=np.float32)
    for _ in range(n_folds):
        angle  = rng.uniform(0, 180)
        cx     = rng.uniform(0.1, 0.9) * w
        cy     = rng.uniform(0.1, 0.9) * h
        width  = rng.uniform(0.03, max_width * 0.6) * w
        angle_rad = np.radians(angle)
        Y, X = np.mgrid[:h, :w]
        dist = (X - cx) * np.cos(angle_rad) + (Y - cy) * np.sin(angle_rad)
        # Bright ridge + dark valley pattern
        highlight_amp = rng.uniform(0.3, 0.6)
        shadow_amp    = rng.uniform(-0.25, -0.1)
        illum += highlight_amp * np.exp(-(dist**2) / (2*(width*0.4)**2))
        illum += shadow_amp    * np.exp(-(dist**2) / (2*(width*1.5)**2))

    illum = np.clip(illum, 0.3, 2.0)
    result = distorted.astype(np.float32) * illum[:, :, np.newaxis]

    # 3. Specular streaks along fold ridges (metallic foil)
    for _ in range(max(1, n_folds // 2)):
        angle  = rng.uniform(0, 180)
        cx     = rng.uniform(0.2, 0.8) * w
        cy     = rng.uniform(0.2, 0.8) * h
        streak_w = rng.uniform(2, 8)
        angle_rad = np.radians(angle)
        Y, X = np.mgrid[:h, :w]
        dist = (X - cx) * np.cos(angle_rad) + (Y - cy) * np.sin(angle_rad)
        streak = 180 * np.exp(-(dist**2) / (2*streak_w**2))
        result += streak[:, :, np.newaxis]

    return np.clip(result, 0, 255).astype(np.uint8)


def make_torn_label(img_bgr: np.ndarray, severity: str = 'moderate') -> np.ndarray:
    """
    Simulate a torn-off barcode label.

    Physical effect:
      - Paper/film is physically absent in the torn region
      - The tear edge is irregular (not straight)
      - Remaining portion may be partially delaminated (blurry/translucent edge)
      - Some modules near the tear are stretched or smeared
      - Quiet zone may be violated where the tear passes through it

    The critical question for DataMatrix ECC 200: does the tear remove the
    solid L-border finder pattern, or does it only damage the data region?

    Severity levels:
      'corner'   — corner torn away: 20% from one corner (diagonal tear)
      'moderate' — roughly 30% from one side, irregular edge
      'severe'   — 40–50% missing from one side, finder pattern compromised
    """
    rng  = np.random.RandomState(55)
    h, w = img_bgr.shape[:2]
    result = img_bgr.copy()

    if severity == 'corner':
        # Remove a triangular corner (top-right)
        tear_depth = int(w * 0.28)
        pts = np.array([
            [w - tear_depth + rng.randint(-10, 5), 0],
            [w, 0],
            [w, tear_depth - rng.randint(-10, 5)],
        ], dtype=np.int32)
        cv2.fillPoly(result, [pts], (255, 255, 255))
        # Add a rough torn edge
        for i in range(len(pts) - 1):
            p1, p2 = pts[i], pts[i+1]
            steps  = max(abs(p2[0]-p1[0]), abs(p2[1]-p1[1]))
            for t in range(steps):
                x = int(p1[0] + (p2[0]-p1[0]) * t / max(steps,1))
                y = int(p1[1] + (p2[1]-p1[1]) * t / max(steps,1))
                jitter_x = rng.randint(-6, 6)
                jitter_y = rng.randint(-6, 6)
                cv2.circle(result, (np.clip(x+jitter_x,0,w-1), np.clip(y+jitter_y,0,h-1)), 4, (255,255,255), -1)

    elif severity == 'moderate':
        # Remove right 30% with a ragged curved edge
        base_x = int(w * 0.70)
        tear_pts = []
        for y in range(0, h+1, 3):
            jitter  = rng.randint(-15, 20)
            wave    = int(10 * np.sin(y * 0.08))
            cut_x   = np.clip(base_x + jitter + wave, int(w*0.55), w)
            tear_pts.append((cut_x, y))
        tear_pts.append((w, h))
        tear_pts.append((w, 0))
        pts = np.array(tear_pts, dtype=np.int32)
        cv2.fillPoly(result, [pts], (255, 255, 255))

        # Delamination: blurry smear near tear edge (5–12px)
        mask = np.zeros((h, w), np.uint8)
        for (cx, cy) in tear_pts[:len(tear_pts)-2]:
            cv2.circle(mask, (cx, cy), 8, 255, -1)
        blur_region = cv2.GaussianBlur(result, (9, 9), 0)
        m3 = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR).astype(np.float32) / 255.0
        result = (result.astype(np.float32) * (1 - m3 * 0.7) +
                  blur_region.astype(np.float32) * m3 * 0.7).astype(np.uint8)

    else:  # severe
        # Remove left 45% — this WILL damage the solid L-border finder
        base_x = int(w * 0.45)
        tear_pts = []
        for y in range(0, h+1, 3):
            jitter  = rng.randint(-20, 25)
            wave    = int(15 * np.sin(y * 0.06))
            cut_x   = np.clip(base_x + jitter + wave, 0, int(w*0.60))
            tear_pts.append((cut_x, y))
        tear_pts.insert(0, (0, 0))
        tear_pts.append((0, h))
        pts = np.array(tear_pts, dtype=np.int32)
        cv2.fillPoly(result, [pts], (255, 255, 255))

    return result


# ─────────────────────────────────────────────────────────────────────────────
# Investigation runner
# ─────────────────────────────────────────────────────────────────────────────

def investigate(name: str, img_bgr: np.ndarray) -> dict:
    h, w = img_bgr.shape[:2]
    print('\n' + '=' * 70)
    print('INVESTIGATION: %s  (%dx%d)' % (name, w, h))
    print('=' * 70)

    # Save the damaged image
    saved = save_bgr(img_bgr, name + '.png')

    # 1. Quality metrics
    quality = image_quality_report(img_bgr)
    print('\n[Quality metrics]')
    for k, v in quality.items():
        print('  %-28s: %s' % (k, v))

    # 2. Localisation
    print('\n[Barcode localisation]')
    localisation = compute_perspective_distortion(img_bgr)
    for k, v in localisation.items():
        print('  %-28s: %s' % (k, v))

    # 3. Full pipeline run (normal path)
    print('\n[Full pipeline run]')
    t0 = time.perf_counter()
    pipeline_result = run_pipeline(img_bgr, t0)
    print('  Pipeline success:    %s' % pipeline_result['success'])
    print('  Winning stage:       %s' % pipeline_result.get('winning_stage', '-'))
    print('  Variants tried:      %d' % pipeline_result.get('variants_tried', 0))
    print('  Total ms:            %s' % pipeline_result.get('total_ms', 0))

    # 4. Per-variant probe (all variants, all binarizers)
    print('\n[Per-variant probe (all variants × all binarizers)]')
    variant_log = probe_all_variants(img_bgr, name)
    success_variants = [e for e in variant_log if e['any_success']]
    print('\n  Successful variants: %d / %d' % (len(success_variants), len(variant_log)))
    if success_variants:
        for sv in success_variants:
            print('    PASS via %s [binarizer=%s]: %s' % (
                sv['variant'], sv.get('first_success_binarizer','?'),
                sv.get('decoded_text','')[:35]))

    # 5. Quick upscale probes on the raw image
    print('\n[Upscale probes on original]')
    for scale in [2, 3]:
        up = cv2.resize(img_bgr, (w*scale, h*scale), interpolation=cv2.INTER_CUBIC)
        r  = decode_image(up)
        result = r[0]['text'][:35] if r else 'FAIL'
        print('  %dx upscale (%dx%d): %s' % (scale, w*scale, h*scale, result))

    # 6. Find-pattern analysis: check whether the L-border is detectable
    print('\n[Finder pattern analysis]')
    gray = to_gray(img_bgr)
    # The solid bottom-left L consists of the bottom row + left column of modules
    # In our 300×300 image: symbol starts at ~(50,50), 199px wide
    # Left border: columns 50..58 (one module = 8px)
    # Bottom border: rows 241..249
    sym_x1, sym_y1, sym_x2, sym_y2 = 50, 50, 249, 249
    left_border  = gray[sym_y1:sym_y2, sym_x1:sym_x1+10]
    bottom_border= gray[sym_y2-10:sym_y2, sym_x1:sym_x2]
    right_alt    = gray[sym_y1:sym_y2, sym_x2-10:sym_x2]  # timing row
    top_alt      = gray[sym_y1:sym_y1+10, sym_x1:sym_x2]  # timing row

    for border_name, region in [
        ('left solid border',   left_border),
        ('bottom solid border', bottom_border),
        ('right timing row',    right_alt),
        ('top timing row',      top_alt),
    ]:
        mean_v = float(np.mean(region))
        std_v  = float(np.std(region))
        dark_p = float(np.mean(region < 128) * 100)
        print('  %-25s mean=%-6.1f std=%-6.1f dark%%=%-5.1f %s' % (
            border_name, mean_v, std_v, dark_p,
            '  <<damaged' if dark_p < 20 else ''))

    return {
        'name': name,
        'shape': [h, w],
        'quality': quality,
        'localisation': localisation,
        'pipeline': {
            'success': pipeline_result['success'],
            'winning_stage': pipeline_result.get('winning_stage', '-'),
            'variants_tried': pipeline_result.get('variants_tried', 0),
            'total_ms': pipeline_result.get('total_ms', 0),
        },
        'variant_log': variant_log,
        'successful_variants': len(success_variants),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    base_img = load_bgr(os.path.join(SRC, 'medicine_1.png'))
    all_results = []

    # ── SCENARIO 1: CRUMPLED FOIL ──────────────────────────────────────────
    print('\n\n' + '#' * 70)
    print('# SCENARIO 1: CRUMPLED BLISTER FOIL')
    print('#' * 70)

    for sev in ['mild', 'moderate', 'severe']:
        crumpled = make_crumpled_foil(base_img, sev)
        r = investigate('crumpled_foil_%s' % sev, crumpled)
        all_results.append(r)

    # ── SCENARIO 2: TORN BARCODE LABEL ────────────────────────────────────
    print('\n\n' + '#' * 70)
    print('# SCENARIO 2: TORN BARCODE LABEL')
    print('#' * 70)

    for sev in ['corner', 'moderate', 'severe']:
        torn = make_torn_label(base_img, sev)
        r = investigate('torn_label_%s' % sev, torn)
        all_results.append(r)

    # ── SUMMARY ───────────────────────────────────────────────────────────
    print('\n\n' + '=' * 70)
    print('INVESTIGATION SUMMARY')
    print('=' * 70)
    print('%-35s %-8s %-10s %-8s %-8s' % ('Scenario', 'Pipeline', 'SuccVar', 'QualityGate', 'ms'))
    print('-' * 70)
    for r in all_results:
        p = r['pipeline']
        q = r['quality']
        flags = []
        if q['is_blurry']:  flags.append('blur')
        if q['is_noisy']:   flags.append('noise')
        if q['has_glare']:  flags.append('glare')
        print('%-35s %-8s %-10s %-8s %-8s' % (
            r['name'],
            'PASS' if p['success'] else 'FAIL',
            '%d/%d' % (r['successful_variants'], len(r['variant_log'])),
            ','.join(flags) or '-',
            p['total_ms'],
        ))

    # Save JSON report
    report_path = os.path.join(OUT, 'investigation_report.json')
    with open(report_path, 'w') as f:
        # Remove non-serialisable numpy types
        json.dump(all_results, f, indent=2, default=str)
    print('\nFull report saved to:', report_path)
    print('Diagnostic images saved to:', OUT)
