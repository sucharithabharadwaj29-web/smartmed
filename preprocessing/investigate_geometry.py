"""
Phase 2 of investigation: geometric and signal-level analysis of exactly
why localisation fails and what information remains in each failure case.
"""
import sys, os, cv2, numpy as np, time
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import zxingcpp
from preprocess_service import (
    to_gray, apply_clahe, apply_otsu, apply_adaptive_gaussian,
    apply_adaptive_mean, suppress_glare, decode_image, _zxing_call,
)
from investigate_failures import (
    make_crumpled_foil, make_torn_label, load_bgr, save_bgr,
)

SRC = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')
OUT = os.path.join(os.path.dirname(__file__), 'investigation_outputs')
os.makedirs(OUT, exist_ok=True)
base_img = load_bgr(os.path.join(SRC, 'medicine_1.png'))
h, w = base_img.shape[:2]

SEP = '-' * 65

def section(title): print('\n' + SEP); print(title); print(SEP)

# ─────────────────────────────────────────────────────────────────────────────
# Part A: Why does crumpled foil fail localisation?
# ─────────────────────────────────────────────────────────────────────────────

section('PART A — CRUMPLED FOIL: Localisation failure analysis')

for sev in ['mild', 'moderate', 'severe']:
    img = make_crumpled_foil(base_img, sev)
    gray = to_gray(img)
    print(f'\n--- crumpled_{sev} ---')

    # 1. Edge map quality: how strong / continuous are the DataMatrix borders?
    blurred = cv2.GaussianBlur(gray, (3,3), 0)
    edges   = cv2.Canny(blurred, 40, 120)
    total_edge_px = int(np.sum(edges > 0))
    print(f'  Canny edge pixels: {total_edge_px}  (clean baseline: ~{int(np.sum(cv2.Canny(cv2.GaussianBlur(to_gray(base_img),(3,3),0),40,120)>0))})')

    # 2. How many straight-line candidates does Hough find?
    lines = cv2.HoughLines(edges, 1, np.pi/180, threshold=60)
    n_lines = len(lines) if lines is not None else 0
    clean_canny = cv2.Canny(cv2.GaussianBlur(to_gray(base_img),(3,3),0),40,120)
    clean_lines = cv2.HoughLines(clean_canny, 1, np.pi/180, 60)
    n_clean_lines = len(clean_lines) if clean_lines is not None else 0
    print(f'  Hough lines found: {n_lines}  (clean baseline: ~{n_clean_lines})')

    # 3. Contour analysis: largest quadrilateral found
    kernel  = cv2.getStructuringElement(cv2.MORPH_RECT, (5,5))
    dilated = cv2.dilate(edges, kernel, iterations=1)
    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    quads = []
    for c in sorted(contours, key=cv2.contourArea, reverse=True)[:15]:
        area = cv2.contourArea(c)
        if area < 500: continue
        peri  = cv2.arcLength(c, True)
        approx = cv2.approxPolyDP(c, 0.03*peri, True)
        quads.append((len(approx), int(area), peri))
    print(f'  Top contours (n_sides, area): {quads[:5]}')

    # 4. Specular highlight distribution: where are the bright regions?
    _, bright = cv2.threshold(gray, 230, 255, cv2.THRESH_BINARY)
    bright_regions = cv2.connectedComponentsWithStats(bright)
    n_regions = bright_regions[0] - 1
    if n_regions > 0:
        sizes = sorted([bright_regions[2][i, cv2.CC_STAT_AREA]
                        for i in range(1, bright_regions[0])], reverse=True)
        print(f'  Bright regions: {n_regions}, top sizes: {sizes[:5]}')
    else:
        print('  Bright regions: none')

    # 5. Dark module ratio after aggressive threshold
    clahe_g = apply_clahe(gray, 3.0, (4,4))
    _, otsu  = cv2.threshold(clahe_g, 0, 255, cv2.THRESH_BINARY+cv2.THRESH_OTSU)
    dark_ratio = float(np.mean(otsu == 0))
    print(f'  Dark module ratio after CLAHE+Otsu: {dark_ratio:.3f}  (clean: ~0.19)')

    # 6. Can we still detect the solid L-border via column/row profiling?
    # Sum along columns in the expected symbol region [50:250, 50:250]
    sym  = gray[50:250, 50:250]
    col_means = np.mean(sym, axis=0)   # mean darkness per column
    row_means = np.mean(sym, axis=1)   # mean darkness per row
    # Left border: columns 0-10 should be very dark
    left_dark  = float(np.mean(col_means[:10]))
    # Bottom border: rows 190-200 should be very dark
    bottom_dark = float(np.mean(row_means[190:200]))
    print(f'  L-border column mean [0-10]: {left_dark:.1f}  (dark=low)')
    print(f'  L-border row mean [190-200]: {bottom_dark:.1f}  (dark=low)')

    # 7. Try glare suppression + re-decode
    suppressed = suppress_glare(img, threshold=230, inpaint_radius=7)
    if suppressed is not None:
        r = decode_image(suppressed)
        print(f'  After glare_suppress(t=230,r=7): {"PASS "+r[0]["text"][:30] if r else "FAIL"}')
    else:
        print('  Glare suppression: coverage too high, skipped')

    # 8. Try aggressive CLAHE (clip=5, tile=4x4) to restore module contrast
    ag_clahe = cv2.createCLAHE(clipLimit=5.0, tileGridSize=(4,4)).apply(gray)
    _, ag_otsu = cv2.threshold(ag_clahe, 0, 255, cv2.THRESH_BINARY+cv2.THRESH_OTSU)
    ag_bgr = cv2.cvtColor(ag_otsu, cv2.COLOR_GRAY2BGR)
    r2 = decode_image(ag_bgr)
    print(f'  Aggressive CLAHE(5.0,4x4)+Otsu: {"PASS "+r2[0]["text"][:30] if r2 else "FAIL"}')

    # Try with all binarizers on aggressive CLAHE
    for b, label in [(zxingcpp.Binarizer.GlobalHistogram,'GlobHist'),
                     (zxingcpp.Binarizer.FixedThreshold,'Fixed'),
                     (zxingcpp.Binarizer.BoolCast,'BoolCast')]:
        r3 = _zxing_call(ag_bgr, b)
        if r3: print(f'    -> {label}: PASS {r3[0]["text"][:30]}')

# ─────────────────────────────────────────────────────────────────────────────
# Part B: Crumpled foil — displacement field analysis
# ─────────────────────────────────────────────────────────────────────────────

section('PART B — CRUMPLED FOIL: Displacement field & module deformation')

for sev in ['mild', 'moderate']:
    img  = make_crumpled_foil(base_img, sev)
    gray = to_gray(img)
    print(f'\n--- crumpled_{sev} ---')

    # Compare with clean image using optical flow to measure deformation
    base_gray = to_gray(base_img)
    flow = cv2.calcOpticalFlowFarneback(
        base_gray, gray,
        None, 0.5, 3, 15, 3, 5, 1.2, 0
    )
    mag, ang = cv2.cartToPolar(flow[..., 0], flow[..., 1])
    print(f'  Optical flow magnitude: mean={mag.mean():.2f} max={mag.max():.2f} std={mag.std():.2f} px')

    # In the symbol region only
    sym_flow = mag[50:250, 50:250]
    print(f'  Within symbol region: mean={sym_flow.mean():.2f} max={sym_flow.max():.2f} px displacement')

    # Modules at 8.3px per module — displacement > 4px would corrupt modules
    pct_corrupted = float(np.mean(sym_flow > 4.0) * 100)
    print(f'  Pixels with >4px displacement (>0.5 module): {pct_corrupted:.1f}%')
    pct_half_module = float(np.mean(sym_flow > 2.0) * 100)
    print(f'  Pixels with >2px displacement (>0.25 module): {pct_half_module:.1f}%')

# ─────────────────────────────────────────────────────────────────────────────
# Part C: Torn label — exact boundary and ECC analysis
# ─────────────────────────────────────────────────────────────────────────────

section('PART C — TORN LABEL: Symbol boundary and finder pattern integrity')

for sev in ['corner', 'moderate', 'severe']:
    img  = make_torn_label(base_img, sev)
    gray = to_gray(img)
    print(f'\n--- torn_{sev} ---')

    # 1. Fraction of symbol area that is white (destroyed)
    sym_region  = gray[50:250, 50:250]
    white_frac  = float(np.mean(sym_region > 200))
    dark_frac   = float(np.mean(sym_region < 60))
    print(f'  Symbol region: white={white_frac:.3f} dark={dark_frac:.3f}')

    # 2. Finder pattern integrity (L-border = bottom row + left column)
    # Left solid column: sym_region[:, 0:9]
    # Bottom solid row:  sym_region[190:200, :]
    left_col = sym_region[:, 0:9]
    bot_row  = sym_region[190:200, :]
    # Right timing: sym_region[:, 190:200] (alternating)
    right_tim = sym_region[:, 190:200]
    top_tim   = sym_region[0:9, :]
    for name, region in [('left_solid_col', left_col),
                         ('bottom_solid_row', bot_row),
                         ('right_timing', right_tim),
                         ('top_timing', top_tim)]:
        mean_v  = float(np.mean(region))
        dark_p  = float(np.mean(region < 128) * 100)
        white_p = float(np.mean(region > 200) * 100)
        flag = '  <<DESTROYED' if white_p > 70 else ('  <<COMPROMISED' if white_p > 20 else '')
        print(f'  {name:<22}: mean={mean_v:5.1f} dark%={dark_p:5.1f} white%={white_p:5.1f}{flag}')

    # 3. Data region analysis: how many of the 24×24 modules are intact?
    # Each module = ~8px. Symbol at [50:250, 50:250] = 200×200px.
    module_size = 200 // 24  # ~8px
    intact_modules = 0
    total_modules  = 0
    for row in range(24):
        for col in range(24):
            y1 = row * module_size
            y2 = y1 + module_size
            x1 = col * module_size
            x2 = x1 + module_size
            cell = sym_region[y1:y2, x1:x2]
            if cell.size == 0: continue
            total_modules += 1
            white_in_cell = float(np.mean(cell > 200))
            if white_in_cell < 0.5:   # more than half intact
                intact_modules += 1
    destroyed_pct = round(100 * (total_modules - intact_modules) / total_modules, 1)
    print(f'  Module grid: {intact_modules}/{total_modules} intact, {destroyed_pct}% destroyed')
    print(f'  ECC 200 handles up to ~25% scattered errors;')
    print(f'  contiguous loss of this severity: {"likely recoverable" if destroyed_pct < 20 else "likely unrecoverable"}')

    # 4. Try direct decode with return_errors=True (zxingcpp 3.x)
    t0 = time.perf_counter()
    try:
        raw = zxingcpp.read_barcodes(img, formats=zxingcpp.BarcodeFormat.All,
                                     try_rotate=True, try_invert=True,
                                     try_denoise=True, return_errors=True)
        ms = round((time.perf_counter()-t0)*1000,1)
        for bc in raw:
            print(f'  zxingcpp(return_errors): valid={bc.valid} error="{bc.error}" text="{bc.text[:30] if bc.text else ""}"  ({ms}ms)')
        if not raw:
            print(f'  zxingcpp(return_errors): no results  ({ms}ms)')
    except Exception as e:
        print(f'  zxingcpp(return_errors): {e}')

# ─────────────────────────────────────────────────────────────────────────────
# Part D: Torn label — what about the moderate case specifically?
# ─────────────────────────────────────────────────────────────────────────────

section('PART D — TORN MODERATE: What specifically fails?')

img  = make_torn_label(base_img, 'moderate')
gray = to_gray(img)

# The torn moderate removes right 30% with a ragged edge.
# DataMatrix right timing row is affected.
# Let's understand the right/top timing rows precisely.

print('\nTiming row signal analysis (moderate torn):')
sym = gray[50:250, 50:250]
# Right timing row: col 190-199 of sym (last 10px before border)
# Should alternate black-white per module = ~8px
right_col = sym[:, 185:200]
print('  Right timing col profile (mean per row, first 48 rows):')
row_vals = [round(float(np.mean(right_col[r:r+8, :])), 1) for r in range(0, 48, 8)]
print('  ', row_vals, '  (expected alternating low/high)')

# Check if the delamination blurring is the issue
print('\nDelamination zone analysis:')
# The moderate torn adds blurring near the tear line
# Measure blur in the rightmost columns (where tear is)
for start_col in [140, 160, 170, 180, 190]:
    col_region = gray[50:250, 50+start_col:50+start_col+15]
    lap_var = float(cv2.Laplacian(col_region, cv2.CV_64F).var())
    mean_v  = float(np.mean(col_region))
    print(f'  cols {start_col}-{start_col+15}: laplacian_var={lap_var:.1f} mean={mean_v:.1f}')

# Try masking the torn region and replacing with neutral gray
print('\nMasked-region decode attempts:')
# Mask: replace white region (>220) with neutral gray (128)
for threshold in [210, 220, 230, 240]:
    masked = img.copy()
    white_px = gray > threshold
    masked[white_px] = [128, 128, 128]
    r = decode_image(masked)
    print(f'  Replace pixels>{threshold} with gray(128): {"PASS "+r[0]["text"][:30] if r else "FAIL"}')

# Replace with black instead
for threshold in [210, 220, 230]:
    masked = img.copy()
    white_px = gray > threshold
    masked[white_px] = [0, 0, 0]
    r = decode_image(masked)
    print(f'  Replace pixels>{threshold} with black(0): {"PASS "+r[0]["text"][:30] if r else "FAIL"}')

# ─────────────────────────────────────────────────────────────────────────────
# Part E: Multi-frame strategy feasibility
# ─────────────────────────────────────────────────────────────────────────────

section('PART E — MULTI-FRAME feasibility analysis')

print("""
Multi-frame recovery applies when the same physical label is photographed
multiple times from slightly different angles/distances, and frames are
combined to improve signal quality.

Analysis of applicability to our two failure cases:

CRUMPLED FOIL:
  The 3D deformation of the foil means each camera frame sees different
  specular hotspot positions (they move with viewing angle). Multiple frames
  could theoretically average out the specular highlights — but only if:
    (a) The camera or foil moves between frames
    (b) The barcode region can be correctly registered (aligned) across frames
  
  With our test images (static PNG files), multi-frame doesn't apply.
  With a live camera: feasible IF the user moves the phone slightly.
  Registration requirement: optical flow or feature matching within the
  DataMatrix region. This is non-trivial on highly distorted foil.

TORN LABEL:
  Multi-frame adds no information when material is physically absent.
  The missing region has no information regardless of viewing angle.
  The only benefit would be better imaging of the surviving portion —
  which the existing preprocessing already handles.
  
  Verdict: multi-frame does NOT help torn labels.

RECOMMENDATION:
  For crumpled foil — multi-frame with selective-frame de-glare is feasible
  as a camera-mode enhancement. Each frame uses different glare positions;
  we select the frame where each barcode region has lowest highlight intensity.
  This requires:
    1. Capture N frames (3–5) while user holds camera steady with slight motion
    2. Align frames to barcode region (Lucas-Kanade or ORB features)
    3. Per-pixel: select minimum intensity (removes specular highlights)
    4. Decode the minimum-intensity composite
  
  Time estimate: 2–4s for user motion + ~200ms per frame processing
  Complexity: HIGH — requires frame capture API changes
""")

print('\nSimulating multi-frame de-glare (synthetic proof-of-concept):')
# Simulate 4 frames with different random seeds (different highlight positions)
img_moderate = make_crumpled_foil(base_img, 'moderate')
frames = [make_crumpled_foil(base_img, 'moderate')]
for seed in [42, 73, 101, 137]:
    # Create variant with same severity but slightly different highlight pattern
    import numpy.random
    numpy.random.seed(seed)
    # Re-run with different RNG
    rng2 = np.random.RandomState(seed)
    h2, w2 = base_img.shape[:2]
    result2 = base_img.astype(np.float32).copy()
    n_folds2 = 6
    map_x2 = np.tile(np.arange(w2, dtype=np.float32), (h2, 1))
    map_y2 = np.tile(np.arange(h2, dtype=np.float32).reshape(-1,1), (1, w2))
    for _ in range(n_folds2):
        angle2 = rng2.uniform(0, 180)
        cx2 = rng2.uniform(0.1, 0.9)*w2; cy2 = rng2.uniform(0.1, 0.9)*h2
        amp2 = rng2.uniform(0.02, 0.10)*w2; wid2 = rng2.uniform(0.05, 0.18)*w2
        ar2 = np.radians(angle2)
        Y2, X2 = np.mgrid[:h2, :w2]
        dist2 = (X2-cx2)*np.cos(ar2) + (Y2-cy2)*np.sin(ar2)
        disp2 = amp2*np.exp(-(dist2**2)/(2*wid2**2))
        map_x2 += disp2*np.sin(ar2); map_y2 += disp2*np.cos(ar2)
    dist3 = cv2.remap(base_img, map_x2, map_y2, cv2.INTER_LINEAR, cv2.BORDER_REFLECT_101)
    # Add different highlight positions
    illum2 = np.ones((h2,w2),np.float32)
    for _ in range(3):
        cx3 = rng2.randint(w2//4, 3*w2//4); cy3 = rng2.randint(h2//4, 3*h2//4)
        r3 = rng2.randint(10, 25)
        Y3, X3 = np.ogrid[:h2, :w2]
        d3 = np.sqrt((X3-cx3)**2+(Y3-cy3)**2)
        illum2 += rng2.uniform(0.3,0.6)*np.exp(-d3**2/(2*(r3/2)**2))
    illum2 = np.clip(illum2, 0.3, 2.0)
    frame = np.clip(dist3.astype(np.float32)*illum2[:,:,np.newaxis], 0, 255).astype(np.uint8)
    frames.append(frame)

# Multi-frame minimum composite
stacked = np.stack([f.astype(np.float32) for f in frames], axis=0)
min_composite = stacked.min(axis=0).astype(np.uint8)
save_bgr(min_composite, 'multiframe_min_composite.png')
r_composite = decode_image(min_composite)
print(f'  Min-composite ({len(frames)} frames): {"PASS "+r_composite[0]["text"][:30] if r_composite else "FAIL"}')

# Also try mean composite
mean_composite = stacked.mean(axis=0).astype(np.uint8)
r_mean = decode_image(mean_composite)
print(f'  Mean-composite ({len(frames)} frames): {"PASS "+r_mean[0]["text"][:30] if r_mean else "FAIL"}')

# CLAHE on min composite
from preprocess_service import apply_clahe, apply_otsu, to_gray, gray_to_bgr
min_clahe_otsu = gray_to_bgr(apply_otsu(apply_clahe(to_gray(min_composite))))
r_mco = decode_image(min_clahe_otsu)
print(f'  Min-composite+CLAHE+Otsu: {"PASS "+r_mco[0]["text"][:30] if r_mco else "FAIL"}')

print('\nGeometry investigation complete.')
