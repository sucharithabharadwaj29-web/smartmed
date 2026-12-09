"""
Test all zxingcpp binarizer modes and advanced decode options.
Test 40-degree perspective, and investigate the optimal decode call params.
"""
import sys, os, cv2, numpy as np, time
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import zxingcpp
from preprocess_service import to_gray, apply_clahe, apply_otsu

SRC = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')

def load_bgr(path):
    return cv2.cvtColor(np.array(Image.open(path).convert('RGB')), cv2.COLOR_RGB2BGR)

def decode_with_binarizer(img_bgr, binarizer, label=""):
    t0 = time.perf_counter()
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
        valid = [r for r in results if r.valid and r.text]
        ms = round((time.perf_counter() - t0) * 1000, 1)
        if valid:
            return True, valid[0].text[:35], ms
        return False, 'FAIL', ms
    except Exception as e:
        return False, str(e)[:40], 0

img = load_bgr(os.path.join(SRC, 'medicine_1.png'))
h, w = img.shape[:2]

print("=" * 65)
print("zxingcpp binarizer comparison")
print("=" * 65)

binarizers = [
    (zxingcpp.Binarizer.LocalAverage, "LocalAverage (default)"),
    (zxingcpp.Binarizer.GlobalHistogram, "GlobalHistogram"),
    (zxingcpp.Binarizer.FixedThreshold, "FixedThreshold"),
    (zxingcpp.Binarizer.BoolCast, "BoolCast"),
]

print("\nClean image:")
for b, label in binarizers:
    ok, text, ms = decode_with_binarizer(img, b, label)
    print(f"  {'PASS' if ok else 'FAIL'}  {label:<30} {text[:30]}  ({ms}ms)")

print("\n25% right occlusion:")
occ25 = img.copy()
occ25[:, int(w*0.75):] = 255
for b, label in binarizers:
    ok, text, ms = decode_with_binarizer(occ25, b, label)
    print(f"  {'PASS' if ok else 'FAIL'}  {label:<30} {text[:30]}  ({ms}ms)")

print("\n40-degree perspective distortion:")
def perspective_distort(img, angle_deg=40):
    h, w = img.shape[:2]
    shift = int(w * np.tan(np.radians(angle_deg)))
    src_pts = np.float32([[0,0],[w,0],[w,h],[0,h]])
    dst_pts = np.float32([[shift,0],[w,0],[w-shift,h],[0,h]])
    M = cv2.getPerspectiveTransform(src_pts, dst_pts)
    return cv2.warpPerspective(img, M, (w,h),
                               borderMode=cv2.BORDER_CONSTANT, borderValue=255)

persp40 = perspective_distort(img, 40)
for b, label in binarizers:
    ok, text, ms = decode_with_binarizer(persp40, b, label)
    print(f"  {'PASS' if ok else 'FAIL'}  {label:<30} {text[:30]}  ({ms}ms)")

# Try perspective + upscale
print("\n40-degree perspective + 2x upscale:")
persp40_up = cv2.resize(persp40, (w*2, h*2), interpolation=cv2.INTER_CUBIC)
for b, label in binarizers:
    ok, text, ms = decode_with_binarizer(persp40_up, b, label)
    print(f"  {'PASS' if ok else 'FAIL'}  {label:<30} {text[:30]}  ({ms}ms)")

# Try perspective + CLAHE + Otsu + different binarizers
print("\n40-degree perspective + CLAHE+Otsu:")
gray40 = to_gray(persp40)
clahe40 = apply_clahe(gray40)
otsu40  = apply_otsu(clahe40)
otsu40_bgr = cv2.cvtColor(otsu40, cv2.COLOR_GRAY2BGR)
for b, label in binarizers:
    ok, text, ms = decode_with_binarizer(otsu40_bgr, b, label)
    print(f"  {'PASS' if ok else 'FAIL'}  {label:<30} {text[:30]}  ({ms}ms)")

# Try perspective correct the 40-degree image
print("\nPerspective-corrected 40deg using contour detection:")
blurred = cv2.GaussianBlur(gray40, (5, 5), 0)
edged   = cv2.Canny(blurred, 20, 80)
kernel  = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
dilated = cv2.dilate(edged, kernel, iterations=1)
contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
contours = sorted(contours, key=cv2.contourArea, reverse=True)
corrected = None
for c in contours[:10]:
    area = cv2.contourArea(c)
    if area < 0.01 * h * w or area > 0.95 * h * w:
        continue
    peri  = cv2.arcLength(c, True)
    approx = cv2.approxPolyDP(c, 0.03 * peri, True)
    if len(approx) == 4:
        pts = approx.reshape(4, 2).astype(np.float32)
        s   = pts.sum(axis=1)
        d   = np.diff(pts, axis=1)
        rect = np.array([pts[np.argmin(s)], pts[np.argmin(d)],
                         pts[np.argmax(s)], pts[np.argmax(d)]], dtype=np.float32)
        ww = int(max(np.linalg.norm(rect[0]-rect[1]), np.linalg.norm(rect[2]-rect[3])))
        hh = int(max(np.linalg.norm(rect[0]-rect[3]), np.linalg.norm(rect[1]-rect[2])))
        if ww < 20 or hh < 20:
            continue
        dst = np.float32([[0,0],[ww,0],[ww,hh],[0,hh]])
        M   = cv2.getPerspectiveTransform(rect, dst)
        corrected = cv2.warpPerspective(gray40, M, (ww, hh))
        print(f"  Found quadrilateral: {ww}x{hh}")
        break

if corrected is not None:
    corr_bgr = cv2.cvtColor(corrected, cv2.COLOR_GRAY2BGR)
    ok, text, ms = decode_with_binarizer(corr_bgr, zxingcpp.Binarizer.LocalAverage, "LocalAverage")
    print(f"  Corrected: {'PASS  '+text if ok else 'FAIL'}  ({ms}ms)")
else:
    print("  No quadrilateral found for perspective correction")

# ── Noise heavy: test faster NLMeans params ────────────────────────────────
print("\nNLMeans timing comparison (noise_heavy medicine_1):")
DMG = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes', 'damaged')
noise_path = os.path.join(DMG, 'medicine_1_noise_heavy.png')
noise_img = load_bgr(noise_path)
gray_noise = to_gray(noise_img)

for h_param, tw, sw in [(7, 7, 21), (5, 5, 15), (10, 7, 21), (5, 7, 15)]:
    t0 = time.perf_counter()
    denoised = cv2.fastNlMeansDenoising(gray_noise, h=h_param, templateWindowSize=tw, searchWindowSize=sw)
    _, otsu_d = cv2.threshold(denoised, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    ms_proc = round((time.perf_counter() - t0) * 1000, 1)
    t1 = time.perf_counter()
    r = zxingcpp.read_barcodes(cv2.cvtColor(otsu_d, cv2.COLOR_GRAY2BGR), formats=zxingcpp.BarcodeFormat.All, try_rotate=True)
    ms_dec = round((time.perf_counter() - t1) * 1000, 1)
    valid = [x for x in r if x.valid and x.text]
    result = valid[0].text[:25] if valid else 'FAIL'
    print(f"  h={h_param} tw={tw} sw={sw}: process={ms_proc}ms decode={ms_dec}ms result={result}")

print("\nDone.")
