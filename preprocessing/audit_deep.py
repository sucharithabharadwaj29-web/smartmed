"""
Deep audit of partial_occlusion_25 failures and investigation of new
techniques that might recover them.

Also: profile slow pipeline stages and identify optimisation opportunities.
"""
import sys, os, cv2, numpy as np, time, json
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
from preprocess_service import decode_image, to_gray, apply_clahe, apply_otsu

SRC  = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')
DMG  = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes', 'damaged')

def load_bgr(path):
    return cv2.cvtColor(np.array(Image.open(path).convert('RGB')), cv2.COLOR_RGB2BGR)

def try_decode(img, label=""):
    t0 = time.perf_counter()
    r = decode_image(img)
    ms = round((time.perf_counter() - t0) * 1000, 1)
    text = r[0]['text'][:40] if r else 'FAIL'
    print(f"  {label:<40}: {text}  ({ms}ms)")
    return bool(r)

# ── 1. Understand the 25% occlusion failure structure ──────────────────────
print("\n=== 1. Partial occlusion anatomy ===")
img = load_bgr(os.path.join(SRC, 'medicine_1.png'))
h, w = img.shape[:2]
print(f"Clean image: {w}x{h}")

# Try different occlusion fractions to find the exact threshold
for frac in [0.05, 0.10, 0.12, 0.15, 0.17, 0.20, 0.22, 0.25]:
    occ = img.copy()
    occ[:, int(w*(1-frac)):] = 255
    r = decode_image(occ)
    ok = "PASS" if r else "FAIL"
    print(f"  Right occlusion {int(frac*100):>3}%: {ok}", end="")
    if r:
        print(f"  text={r[0]['text'][:30]}")
    else:
        print()

# Try LEFT-side occlusion (removes finder pattern)
print("\nLeft-side occlusion (removes solid border):")
for frac in [0.05, 0.10, 0.15]:
    occ = img.copy()
    occ[:, :int(w*frac)] = 255
    r = decode_image(occ)
    ok = "PASS" if r else "FAIL"
    print(f"  Left occlusion {int(frac*100):>3}%: {ok}")

# Try BOTTOM-side occlusion
print("\nBottom-side occlusion:")
for frac in [0.10, 0.15, 0.20, 0.25]:
    occ = img.copy()
    occ[int(h*(1-frac)):, :] = 255
    r = decode_image(occ)
    ok = "PASS" if r else "FAIL"
    print(f"  Bottom occlusion {int(frac*100):>3}%: {ok}")

# ── 2. Test super-resolution / upscaling on 25% occluded ──────────────────
print("\n=== 2. Upscaling on 25% occluded (right side) ===")
occ25 = img.copy()
occ25[:, int(w*0.75):] = 255
print("Baseline (300x300):", "PASS" if decode_image(occ25) else "FAIL")

for scale in [2, 3, 4]:
    up = cv2.resize(occ25, (w*scale, h*scale), interpolation=cv2.INTER_CUBIC)
    r = decode_image(up)
    print(f"  {scale}x upscale ({w*scale}x{h*scale}): {'PASS  '+r[0]['text'][:25] if r else 'FAIL'}")

# ── 3. Test cropping to the visible region ─────────────────────────────────
print("\n=== 3. Crop to visible region before decode ===")
# DataMatrix 25% right occ: columns 0..224 contain 75% of the symbol
# Note: we do NOT try to decode a partial symbol — zxingcpp can sometimes
# handle codes where a few rows/cols are intact but the quiet zone is preserved
crop75 = img[:, :int(w*0.75)]  # 225x300
r = decode_image(crop75)
print(f"  Cropped to 75% width ({crop75.shape[1]}x{crop75.shape[0]}): {'PASS  '+r[0]['text'][:25] if r else 'FAIL'}")

crop_otsu = apply_otsu(to_gray(crop75))
crop_bgr  = cv2.cvtColor(crop_otsu, cv2.COLOR_GRAY2BGR)
r2 = decode_image(crop_bgr)
print(f"  Cropped+Otsu: {'PASS  '+r2[0]['text'][:25] if r2 else 'FAIL'}")

# ── 4. Inpainting on the occluded region ──────────────────────────────────
print("\n=== 4. Inpainting (Telea/NS) on occluded region ===")
# Create mask where white occlusion was added
occ25_gray = to_gray(occ25)
clean_gray  = to_gray(img)
# Mask: pixels that are pure white in occluded but not in clean = added occlusion
diff = cv2.absdiff(occ25_gray, clean_gray)
_, mask = cv2.threshold(diff, 50, 255, cv2.THRESH_BINARY)
mask_dilated = cv2.dilate(mask, np.ones((3,3), np.uint8), iterations=1)

# Try Telea inpainting
inpainted_telea = cv2.inpaint(occ25, mask_dilated, inpaintRadius=3, flags=cv2.INPAINT_TELEA)
r3 = decode_image(inpainted_telea)
print(f"  Telea inpainting (radius=3): {'PASS  '+r3[0]['text'][:25] if r3 else 'FAIL'}")

inpainted_ns = cv2.inpaint(occ25, mask_dilated, inpaintRadius=3, flags=cv2.INPAINT_NS)
r4 = decode_image(inpainted_ns)
print(f"  NS inpainting (radius=3): {'PASS  '+r4[0]['text'][:25] if r4 else 'FAIL'}")

# Try with the KNOWN occluded region (right 25%)
mask_right = np.zeros(occ25.shape[:2], np.uint8)
mask_right[:, int(w*0.75):] = 255
inp5 = cv2.inpaint(occ25, mask_right, inpaintRadius=5, flags=cv2.INPAINT_TELEA)
r5 = decode_image(inp5)
print(f"  Telea inpainting (right 25% mask, r=5): {'PASS  '+r5[0]['text'][:25] if r5 else 'FAIL'}")

inp6 = cv2.inpaint(occ25, mask_right, inpaintRadius=8, flags=cv2.INPAINT_TELEA)
r6 = decode_image(inp6)
print(f"  Telea inpainting (right 25% mask, r=8): {'PASS  '+r6[0]['text'][:25] if r6 else 'FAIL'}")

# ── 5. Profile stage timing on a heavy-noise image ────────────────────────
print("\n=== 5. Stage timing profile (noise_heavy medicine_1) ===")
noise_path = os.path.join(DMG, 'medicine_1_noise_heavy.png')
noise_img = load_bgr(noise_path)

stages = [
    ("original",        noise_img),
    ("grayscale",       cv2.cvtColor(to_gray(noise_img), cv2.COLOR_GRAY2BGR)),
    ("clahe_otsu",      cv2.cvtColor(apply_otsu(apply_clahe(to_gray(noise_img))), cv2.COLOR_GRAY2BGR)),
]
for label, candidate in stages:
    t0 = time.perf_counter()
    r = decode_image(candidate)
    ms = round((time.perf_counter() - t0) * 1000, 1)
    result = r[0]['text'][:25] if r else 'FAIL'
    print(f"  {label:<25}: {result}  ({ms}ms)")

# NLMeans denoising timing (the slowest stage)
t0 = time.perf_counter()
gray = to_gray(noise_img)
denoised = cv2.fastNlMeansDenoising(gray, h=7, templateWindowSize=7, searchWindowSize=21)
ms_nlm = round((time.perf_counter() - t0) * 1000, 1)
print(f"  NLMeans (h=7, 7, 21):      {ms_nlm}ms (decode only part of cost)")

t0 = time.perf_counter()
denoised2 = cv2.fastNlMeansDenoising(gray, h=5, templateWindowSize=5, searchWindowSize=15)
ms_nlm2 = round((time.perf_counter() - t0) * 1000, 1)
print(f"  NLMeans (h=5, 5, 15):      {ms_nlm2}ms (faster params)")

# ── 6. Test new glare/reflection suppression technique ────────────────────
print("\n=== 6. Glare / specular reflection simulation ===")
# Simulate a specular highlight on medicine_1 (small bright region)
glare_img = img.copy()
cv2.circle(glare_img, (150, 150), 30, (255, 255, 255), -1)
r_glare = decode_image(glare_img)
print(f"  Glare sim (circle r=30): {'PASS' if r_glare else 'FAIL'}")

# Larger glare
glare_img2 = img.copy()
cv2.circle(glare_img2, (100, 100), 60, (255, 255, 255), -1)
r_glare2 = decode_image(glare_img2)
print(f"  Glare sim (circle r=60): {'PASS' if r_glare2 else 'FAIL'}")

# Glare suppression: inpaint bright spots
def suppress_glare(img_bgr, threshold=250):
    gray = to_gray(img_bgr)
    _, highlight_mask = cv2.threshold(gray, threshold, 255, cv2.THRESH_BINARY)
    highlight_mask = cv2.dilate(highlight_mask, np.ones((3,3), np.uint8), iterations=2)
    if np.sum(highlight_mask > 0) > 0.4 * gray.size:
        return img_bgr  # too much coverage, don't inpaint
    inpainted = cv2.inpaint(img_bgr, highlight_mask, inpaintRadius=4, flags=cv2.INPAINT_TELEA)
    return inpainted

for glare_img_test, label in [(glare_img, "r=30"), (glare_img2, "r=60")]:
    suppressed = suppress_glare(glare_img_test, threshold=240)
    r = decode_image(suppressed)
    print(f"  Glare-suppressed ({label}): {'PASS  '+r[0]['text'][:25] if r else 'FAIL'}")

print("\nAudit complete.")
