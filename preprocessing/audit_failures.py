"""
Audit: identify and analyse every case that is expected to succeed but fails.
Understand the failure mechanism for each damage type.
"""
import sys, os, cv2, numpy as np, time, json
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
from preprocess_service import decode_image, run_pipeline, to_gray, apply_clahe

SRC  = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')
DMG  = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes', 'damaged')

def load_bgr(path):
    return cv2.cvtColor(np.array(Image.open(path).convert('RGB')), cv2.COLOR_RGB2BGR)

def image_stats(img_bgr):
    """Compute basic quality metrics."""
    gray = to_gray(img_bgr)
    mean_v  = float(np.mean(gray))
    std_v   = float(np.std(gray))
    # Laplacian variance = blur measure (higher = sharper)
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    # Contrast ratio of the thresholded result
    clahe_g = apply_clahe(gray)
    _, otsu  = cv2.threshold(clahe_g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    n_black = int(np.sum(otsu == 0))
    n_white = int(np.sum(otsu == 255))
    total   = n_black + n_white
    dark_ratio = n_black / total if total else 0.0
    return {
        "mean": round(mean_v, 1),
        "std": round(std_v, 1),
        "laplacian_var": round(lap_var, 1),
        "dark_module_ratio": round(dark_ratio, 3),
    }

with open(os.path.join(DMG, 'manifest.json')) as f:
    manifest = json.load(f)

print("=" * 70)
print("Audit: Expected-success failures")
print("=" * 70)

# Track failures
failure_data = []
all_pass = []

for entry in manifest:
    if not entry['expected_success']:
        continue
    path = os.path.join(DMG, entry['variant'])
    img = load_bgr(path)
    t0 = time.perf_counter()
    r  = run_pipeline(img, t0)
    
    record = {
        'damage_type': entry['damage_type'],
        'variant': entry['variant'],
        'success': r['success'],
        'stage': r.get('winning_stage', '-'),
        'variants_tried': r.get('variants_tried', 0),
        'ms': r.get('total_ms', 0),
        'stats': image_stats(img),
    }
    if r['success']:
        all_pass.append(record)
    else:
        failure_data.append(record)

print(f"\nPassed: {len(all_pass)}, Failed: {len(failure_data)}")
print(f"\nFailed cases (expected to succeed):")
print(f"{'Damage Type':<30} {'Variant':<35} {'Variants':>8} {'ms':>7}")
print("-" * 80)
for fd in failure_data:
    variant_short = fd['variant'][-34:]
    print(f"{fd['damage_type']:<30} {variant_short:<35} {fd['variants_tried']:>8} {fd['ms']:>7}")
    s = fd['stats']
    print(f"  stats: mean={s['mean']} std={s['std']} laplacian={s['laplacian_var']} dark_ratio={s['dark_module_ratio']}")

# Compare stats between passing and failing for same damage type
print(f"\n\nMean image stats for failed vs passing cases:")
pass_stats = {}
for rec in all_pass:
    dm = rec['damage_type']
    if dm not in pass_stats:
        pass_stats[dm] = []
    pass_stats[dm].append(rec['stats'])

fail_stats = {}
for rec in failure_data:
    dm = rec['damage_type']
    if dm not in fail_stats:
        fail_stats[dm] = []
    fail_stats[dm].append(rec['stats'])

for dm in sorted(fail_stats.keys()):
    fs = fail_stats[dm]
    ps = pass_stats.get(dm, [])
    f_lap = round(sum(s['laplacian_var'] for s in fs) / len(fs), 1)
    f_std = round(sum(s['std'] for s in fs) / len(fs), 1)
    f_dr  = round(sum(s['dark_module_ratio'] for s in fs) / len(fs), 3)
    if ps:
        p_lap = round(sum(s['laplacian_var'] for s in ps) / len(ps), 1)
        p_std = round(sum(s['std'] for s in ps) / len(ps), 1)
        p_dr  = round(sum(s['dark_module_ratio'] for s in ps) / len(ps), 3)
        print(f"  {dm}: FAIL laplacian={f_lap} std={f_std} dr={f_dr}  "
              f"| PASS laplacian={p_lap} std={p_std} dr={p_dr}")
    else:
        print(f"  {dm}: FAIL laplacian={f_lap} std={f_std} dr={f_dr}  (no passing examples)")
