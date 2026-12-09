"""
Live end-to-end test: POST /api/scan/preprocess-multiframe through Express
to the Python service. Also verifies error_type passthrough on failure.
"""
import base64, json, sys, os
import cv2, numpy as np
import urllib.request, urllib.error

SRC = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
from investigate_failures import make_crumpled_foil

BE = "http://127.0.0.1:5000"

def load_bgr(path):
    return cv2.cvtColor(np.array(Image.open(path).convert('RGB')), cv2.COLOR_RGB2BGR)

def b64_of(img):
    ok, buf = cv2.imencode('.png', img)
    return base64.b64encode(buf).decode()

def post(url, payload, timeout=60):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                 headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')

def get(url, timeout=10):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')

def add_highlight(img, cx, cy, radius=20):
    result = img.copy().astype(np.float32)
    Y, X = np.ogrid[:img.shape[0], :img.shape[1]]
    dist = np.sqrt((X-cx)**2 + (Y-cy)**2)
    result += (np.exp(-dist**2/(2*(radius/2)**2)) * 180)[:, :, np.newaxis]
    return np.clip(result, 0, 255).astype(np.uint8)

base = load_bgr(os.path.join(SRC, 'medicine_1.png'))
all_ok = True

print("1) Health")
s, h = get(f"{BE}/api/scan/preprocess-health")
print(f"   status={s} available={h.get('available')}")
all_ok &= s == 200 and h.get('available') is True

print("2) Multi-frame: base + 4 complementary highlights (expect decode)")
frames = [
    b64_of(add_highlight(base, 80, 80)),
    b64_of(add_highlight(base, 220, 80)),
    b64_of(add_highlight(base, 80, 220)),
    b64_of(add_highlight(base, 220, 220)),
    b64_of(add_highlight(base, 150, 150)),
]
s, r = post(f"{BE}/api/scan/preprocess-multiframe",
            {'frames': frames, 'scanMethod': 'camera'})
mf = r.get('multiframe', {})
print(f"   status={s} success={r.get('success')}")
print(f"   frames {mf.get('frames_accepted')}/{mf.get('frames_received')} accepted, source={mf.get('source')}")
# 200 = medicine found; 404 = decoded+parsed but medicine not in DB (both = decode success)
decoded = bool(r.get('gs1Data') or r.get('medicine'))
if decoded:
    g = r.get('gs1Data', {})
    print(f"   gs1 gtin={g.get('gtin')} batch={g.get('batchNumber')}")
    print(f"   stage={r.get('preprocessing', {}).get('winning_stage')}")
    all_ok = True
else:
    print(f"   error={r.get('error','')[:80]}")
    all_ok = False

print("3) Multi-frame: crumpled foil (expect 422 + SEVERE_DISTORTION)")
crumpled = [b64_of(make_crumpled_foil(base, 'moderate')) for _ in range(3)]
s, r = post(f"{BE}/api/scan/preprocess-multiframe",
            {'frames': crumpled, 'scanMethod': 'camera'})
mf = r.get('multiframe', {})
print(f"   status={s} success={r.get('success')}")
print(f"   error_type={r.get('error_type')}")
print(f"   error={r.get('error','')[:70]}")
print(f"   frames {mf.get('frames_accepted')}/{mf.get('frames_received')}, source={mf.get('source')}")
ok3 = (s == 422 and r.get('error_type') == 'SEVERE_DISTORTION')
all_ok &= ok3
if not ok3: print("   ^ FAILED: expected 422 + SEVERE_DISTORTION")

print("4) Single-frame preprocess: crumpled (expect 422 + SEVERE_DISTORTION)")
s, r = post(f"{BE}/api/scan/preprocess",
            {'image': crumpled[0], 'scanMethod': 'camera'})
ok4 = (s == 422 and r.get('error_type') == 'SEVERE_DISTORTION')
print(f"   status={s} error_type={r.get('error_type')}")
all_ok &= ok4
if not ok4: print("   ^ FAILED: expected 422 + SEVERE_DISTORTION")

print("5) Single-frame preprocess: clean (expect decode)")
s, r = post(f"{BE}/api/scan/preprocess",
            {'image': b64_of(base), 'scanMethod': 'upload'})
decoded5 = bool(r.get('gs1Data') or r.get('medicine'))
ok5 = (s in (200, 404)) and decoded5
print(f"   status={s} decoded={decoded5}")
if r.get('gs1Data'): print(f"   gtin={r['gs1Data'].get('gtin')}")
all_ok &= ok5
if not ok5: print(f"   ^ note: error={r.get('error','')[:70]}")

print()
print("ALL LIVE TESTS PASSED" if all_ok else "SOME LIVE TESTS FAILED")
sys.exit(0 if all_ok else 1)
