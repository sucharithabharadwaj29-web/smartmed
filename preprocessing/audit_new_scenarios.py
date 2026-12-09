"""
Test additional damage scenarios not in the original test suite:
- torn labels (irregular edge damage)
- foil reflections / metallic glare  
- perspective distortion (barcode photographed at angle)
- combined blur + contrast reduction
- heavy JPEG compression artefacts
- ink bleed / module spread
- partial cut from TOP (most common for blister cutting)
"""
import sys, os, cv2, numpy as np, time
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
from preprocess_service import decode_image, run_pipeline, to_gray, apply_clahe, apply_otsu

SRC = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')

def load_bgr(path):
    return cv2.cvtColor(np.array(Image.open(path).convert('RGB')), cv2.COLOR_RGB2BGR)

def run_test(label, img):
    t0 = time.perf_counter()
    r = run_pipeline(img, t0)
    ms = round((time.perf_counter() - t0) * 1000, 1)
    if r['success']:
        print(f"  PASS  {label:<45} stage={r['winning_stage']:<25} {ms}ms")
    else:
        print(f"  FAIL  {label:<45} tried={r['variants_tried']}  {ms}ms")
    return r['success']

img = load_bgr(os.path.join(SRC, 'medicine_1.png'))
h, w = img.shape[:2]

print("=" * 75)
print("New damage scenario tests (medicine_1.png as reference)")
print("=" * 75)

# ── 1. Torn label simulations ──────────────────────────────────────────────
print("\n--- Torn label (irregular edge damage) ---")

def torn_edge(img, side='right', severity=0.15):
    """Simulate a torn/ragged edge — not a straight cut."""
    result = img.copy()
    h, w = result.shape[:2]
    rng = np.random.RandomState(42)
    if side == 'right':
        base_x = int(w * (1 - severity))
        for y in range(h):
            cut_x = base_x + rng.randint(-int(w*0.05), int(w*0.03))
            cut_x = max(0, min(w, cut_x))
            result[y, cut_x:] = 255
    elif side == 'top':
        base_y = int(h * severity)
        for x in range(w):
            cut_y = base_y + rng.randint(-int(h*0.05), int(h*0.03))
            cut_y = max(0, min(h, cut_y))
            result[:cut_y, x] = 255
    return result

for sev in [0.10, 0.15, 0.20]:
    for side in ['right', 'top']:
        t = torn_edge(img, side=side, severity=sev)
        run_test(f"torn_{side}_{int(sev*100)}pct", t)

# ── 2. Metallic / specular foil reflections ───────────────────────────────
print("\n--- Specular reflections (blister foil simulation) ---")

def foil_reflection(img, num_spots=3, max_radius=25):
    """Simulate multiple small specular hotspots typical of foil packaging."""
    result = img.copy().astype(np.float32)
    rng = np.random.RandomState(99)
    h, w = img.shape[:2]
    for _ in range(num_spots):
        cx = rng.randint(w // 4, 3 * w // 4)
        cy = rng.randint(h // 4, 3 * h // 4)
        r  = rng.randint(10, max_radius)
        # Gaussian highlight
        Y, X = np.ogrid[:h, :w]
        dist  = np.sqrt((X - cx)**2 + (Y - cy)**2)
        bloom = np.exp(-dist**2 / (2 * (r/2)**2)) * 200
        result += bloom[:, :, np.newaxis]
    return np.clip(result, 0, 255).astype(np.uint8)

for n in [1, 2, 3]:
    for r in [15, 30]:
        f = foil_reflection(img, num_spots=n, max_radius=r)
        run_test(f"foil_reflection_x{n}_r{r}", f)

# ── 3. Perspective distortion ─────────────────────────────────────────────
print("\n--- Perspective distortion ---")

def perspective_distort(img, angle_deg=20):
    """Simulate photographing a barcode from a small angle off normal."""
    h, w = img.shape[:2]
    shift = int(w * np.tan(np.radians(angle_deg)))
    src_pts = np.float32([[0,0],[w,0],[w,h],[0,h]])
    dst_pts = np.float32([[shift,0],[w,0],[w-shift,h],[0,h]])
    M = cv2.getPerspectiveTransform(src_pts, dst_pts)
    return cv2.warpPerspective(img, M, (w,h),
                               borderMode=cv2.BORDER_CONSTANT, borderValue=255)

for angle in [10, 20, 30, 40]:
    p = perspective_distort(img, angle)
    run_test(f"perspective_distort_{angle}deg", p)

# ── 4. Combined severe scenarios ──────────────────────────────────────────
print("\n--- Combined damage scenarios ---")

def jpeg_compress(img, quality=20):
    """Simulate heavy JPEG compression artefacts."""
    encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
    _, enc = cv2.imencode('.jpg', img, encode_param)
    return cv2.imdecode(enc, cv2.IMREAD_COLOR)

for q in [80, 50, 30, 20, 10]:
    j = jpeg_compress(img, q)
    run_test(f"jpeg_quality_{q}", j)

# Blur + low contrast (common camera photo scenario)
for blur_k in [3, 5, 7]:
    for contrast in [0.7, 0.5, 0.3]:
        blurred = cv2.GaussianBlur(img, (blur_k, blur_k), 0)
        mid = np.full_like(blurred, 128, dtype=np.float32)
        combined = np.clip(blurred.astype(np.float32) * contrast + mid * (1-contrast), 0, 255).astype(np.uint8)
        run_test(f"blur_k{blur_k}_contrast{int(contrast*10)}", combined)

# Top + right simultaneous cut (L-shaped damage)
def l_cut(img, top_frac=0.10, right_frac=0.15):
    result = img.copy()
    h, w = result.shape[:2]
    result[:int(h*top_frac), :]  = 255
    result[:, int(w*(1-right_frac)):] = 255
    return result

for tf, rf in [(0.10, 0.10), (0.10, 0.15), (0.15, 0.10)]:
    lc = l_cut(img, tf, rf)
    run_test(f"l_cut_top{int(tf*100)}_right{int(rf*100)}", lc)

print("\nDone.")
