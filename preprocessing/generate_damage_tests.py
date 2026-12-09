"""
SmartMed Damage Test Dataset Generator
=======================================
Creates controlled damage variants of the 6 clean test barcodes.
Each variant simulates a specific real-world degradation scenario.
Saves images to test-barcodes/damaged/ and returns a manifest.

Damage types (simulated, NOT physically tested on printed barcodes):
  1. gaussian_blur_mild      - slight camera blur
  2. gaussian_blur_heavy     - severe out-of-focus
  3. noise_light             - light random noise (scratched foil)
  4. noise_heavy             - heavy noise (worn blister)
  5. contrast_low            - reduced contrast (faded print)
  6. uneven_illumination     - shadow across half the code
  7. scratch_horizontal      - horizontal white line through center
  8. scratch_diagonal        - diagonal scratch
  9. partial_occlusion_25    - 25% of area covered
  10. partial_occlusion_50   - 50% of area covered (exceeds ECC 200 capacity)
  11. cut_edge_10pct         - 10% cropped from one edge
  12. cut_edge_25pct         - 25% cropped (finder pattern damage)
  13. rotation_15deg         - 15 degree tilt
  14. rotation_45deg         - 45 degree tilt
  15. combined_blur_noise    - blur + noise combined

NOTE: ECC 200 error correction can recover up to ~25% module errors.
      Variants with damage >25% are expected to fail — documented here as limits.
"""

import os
import sys
import json
import io
import cv2
import numpy as np
from PIL import Image

SRC_DIR  = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')
OUT_DIR  = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes', 'damaged')
os.makedirs(OUT_DIR, exist_ok=True)


def load_bgr(path: str) -> np.ndarray:
    pil = Image.open(path).convert('RGB')
    return cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)


def save_bgr(img: np.ndarray, path: str) -> None:
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    Image.fromarray(rgb).save(path)


def gaussian_blur(img: np.ndarray, ksize: int) -> np.ndarray:
    ksize = ksize if ksize % 2 == 1 else ksize + 1
    return cv2.GaussianBlur(img, (ksize, ksize), 0)


def add_gaussian_noise(img: np.ndarray, sigma: float) -> np.ndarray:
    noise = np.random.normal(0, sigma, img.shape).astype(np.float32)
    noisy = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    return noisy


def reduce_contrast(img: np.ndarray, factor: float) -> np.ndarray:
    """Factor < 1 reduces contrast toward mid-gray."""
    mid = np.full_like(img, 128, dtype=np.float32)
    result = cv2.addWeighted(img.astype(np.float32), factor, mid, 1 - factor, 0)
    return np.clip(result, 0, 255).astype(np.uint8)


def uneven_illumination(img: np.ndarray) -> np.ndarray:
    """Simulate shadow gradient across the image."""
    h, w = img.shape[:2]
    gradient = np.linspace(0.4, 1.0, w, dtype=np.float32)
    gradient = np.tile(gradient, (h, 1))
    if len(img.shape) == 3:
        gradient = gradient[:, :, np.newaxis]
    result = np.clip(img.astype(np.float32) * gradient, 0, 255).astype(np.uint8)
    return result


def add_scratch(img: np.ndarray, orientation: str = 'horizontal') -> np.ndarray:
    result = img.copy()
    h, w = result.shape[:2]
    if orientation == 'horizontal':
        y = h // 2
        cv2.line(result, (0, y), (w, y), (255, 255, 255), thickness=4)
    elif orientation == 'diagonal':
        cv2.line(result, (0, 0), (w, h), (255, 255, 255), thickness=3)
    return result


def partial_occlusion(img: np.ndarray, fraction: float) -> np.ndarray:
    """Cover fraction of image area with white (simulates sticker/dirt)."""
    result = img.copy()
    h, w = result.shape[:2]
    occ_w = int(w * fraction)
    result[:, w - occ_w:] = 255
    return result


def cut_edge(img: np.ndarray, fraction: float, side: str = 'right') -> np.ndarray:
    """Crop fraction from one edge (simulates cut blister)."""
    h, w = img.shape[:2]
    keep = int(w * (1 - fraction))
    if side == 'right':
        cropped = img[:, :keep]
    elif side == 'left':
        cropped = img[:, w - keep:]
    # Pad back to original size with white so decoder sees original dimensions
    result = np.full_like(img, 255)
    result[:, :keep] = cropped
    return result


def rotate_image(img: np.ndarray, angle: float) -> np.ndarray:
    """Rotate and pad with white background."""
    h, w = img.shape[:2]
    cx, cy = w // 2, h // 2
    M = cv2.getRotationMatrix2D((cx, cy), angle, 1.0)
    result = cv2.warpAffine(img, M, (w, h),
                            flags=cv2.INTER_LINEAR,
                            borderMode=cv2.BORDER_CONSTANT,
                            borderValue=(255, 255, 255))
    return result


def torn_edge(img: np.ndarray, side: str = 'right', severity: float = 0.15) -> np.ndarray:
    """Simulate a ragged torn edge — not a straight cut."""
    result = img.copy()
    h, w = result.shape[:2]
    rng = np.random.RandomState(42)
    if side == 'right':
        base_x = int(w * (1 - severity))
        for y in range(h):
            cut_x = base_x + rng.randint(-int(w * 0.05), int(w * 0.03))
            cut_x = max(0, min(w, cut_x))
            result[y, cut_x:] = 255
    elif side == 'top':
        base_y = int(h * severity)
        for x in range(w):
            cut_y = base_y + rng.randint(-int(h * 0.05), int(h * 0.03))
            cut_y = max(0, min(h, cut_y))
            result[:cut_y, x] = 255
    return result


def foil_reflection(img: np.ndarray, num_spots: int = 2, max_radius: int = 25) -> np.ndarray:
    """Simulate specular hotspots typical of metallic blister foil."""
    result = img.copy().astype(np.float32)
    rng = np.random.RandomState(99)
    h, w = img.shape[:2]
    for _ in range(num_spots):
        cx = rng.randint(w // 4, 3 * w // 4)
        cy = rng.randint(h // 4, 3 * h // 4)
        r  = rng.randint(10, max_radius)
        Y, X   = np.ogrid[:h, :w]
        dist   = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
        bloom  = np.exp(-dist ** 2 / (2 * (r / 2) ** 2)) * 200
        result += bloom[:, :, np.newaxis]
    return np.clip(result, 0, 255).astype(np.uint8)


def perspective_distort(img: np.ndarray, angle_deg: float = 20) -> np.ndarray:
    """Simulate photographing a barcode from an angle off normal."""
    h, w = img.shape[:2]
    shift = int(w * np.tan(np.radians(angle_deg)))
    src_pts = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    dst_pts = np.float32([[shift, 0], [w, 0], [w - shift, h], [0, h]])
    M = cv2.getPerspectiveTransform(src_pts, dst_pts)
    return cv2.warpPerspective(img, M, (w, h),
                               borderMode=cv2.BORDER_CONSTANT, borderValue=255)


def jpeg_artefacts(img: np.ndarray, quality: int = 20) -> np.ndarray:
    """Simulate heavy JPEG compression."""
    encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
    _, enc = cv2.imencode('.jpg', img, encode_param)
    return cv2.imdecode(enc, cv2.IMREAD_COLOR)


DAMAGE_SPEC = [
    # Original 15 scenarios (preserved exactly)
    ("gaussian_blur_mild",    lambda i: gaussian_blur(i, 3),                   True,  "mild blur, decoder handles"),
    ("gaussian_blur_heavy",   lambda i: gaussian_blur(i, 11),                  False, "severe blur destroys module edges"),
    ("noise_light",           lambda i: add_gaussian_noise(i, 15),             True,  "light noise within ECC capacity"),
    ("noise_heavy",           lambda i: add_gaussian_noise(i, 60),             False, "heavy noise likely exceeds ECC"),
    ("contrast_low",          lambda i: reduce_contrast(i, 0.4),               True,  "CLAHE should recover contrast"),
    ("uneven_illumination",   lambda i: uneven_illumination(i),                True,  "CLAHE adaptive equalisation"),
    ("scratch_horizontal",    lambda i: add_scratch(i, 'horizontal'),          True,  "single scratch within ECC"),
    ("scratch_diagonal",      lambda i: add_scratch(i, 'diagonal'),            True,  "diagonal scratch within ECC"),
    ("partial_occlusion_25",  lambda i: partial_occlusion(i, 0.25),            False, ">=20% contiguous exceeds ECC 200"),
    ("partial_occlusion_50",  lambda i: partial_occlusion(i, 0.50),            False, "50% exceeds ECC 200 capacity"),
    ("cut_edge_10pct",        lambda i: cut_edge(i, 0.10),                     True,  "10% cut, finder pattern intact"),
    ("cut_edge_25pct",        lambda i: cut_edge(i, 0.25),                     False, "25% cut removes finder pattern"),
    ("rotation_15deg",        lambda i: rotate_image(i, 15),                   True,  "try_rotate handles 15 degrees"),
    ("rotation_45deg",        lambda i: rotate_image(i, 45),                   True,  "try_rotate handles 45 degrees"),
    ("combined_blur_noise",   lambda i: add_gaussian_noise(gaussian_blur(i, 5), 25),
                                                                               True,  "realistic camera + packaging combo"),
    # New scenarios added in v2
    ("torn_right_15pct",      lambda i: torn_edge(i, 'right', 0.15),           True,  "ragged torn right edge ~15%"),
    ("torn_top_15pct",        lambda i: torn_edge(i, 'top',   0.15),           True,  "ragged torn top edge ~15%"),
    ("foil_reflection",       lambda i: foil_reflection(i, 2, 25),             True,  "specular hotspots on blister foil"),
    ("perspective_20deg",     lambda i: perspective_distort(i, 20),            True,  "20-degree perspective tilt"),
    ("perspective_35deg",     lambda i: perspective_distort(i, 35),            True,  "35-degree perspective tilt"),
    ("jpeg_quality_20",       lambda i: jpeg_artefacts(i, 20),                 True,  "heavy JPEG compression"),
    ("combined_blur_contrast",lambda i: cv2.addWeighted(
                                           gaussian_blur(i, 5).astype(np.float32), 0.5,
                                           np.full_like(i, 128, dtype=np.float32), 0.5, 0
                                       ).astype(np.uint8),                     True,  "blur + reduced contrast combined"),
]


def generate() -> list[dict]:
    manifest = []
    src_files = sorted([f for f in os.listdir(SRC_DIR) if f.endswith('.png') and not os.path.isdir(os.path.join(SRC_DIR, f))])

    for src_name in src_files:
        src_path = os.path.join(SRC_DIR, src_name)
        clean = load_bgr(src_path)
        base = src_name.replace('.png', '')

        for dmg_name, transform, expected, notes in DAMAGE_SPEC:
            np.random.seed(42)   # reproducible noise
            damaged = transform(clean)
            out_name = f"{base}_{dmg_name}.png"
            out_path = os.path.join(OUT_DIR, out_name)
            save_bgr(damaged, out_path)

            manifest.append({
                "source": src_name,
                "variant": out_name,
                "damage_type": dmg_name,
                "expected_success": expected,
                "notes": notes,
            })

    print(f"Generated {len(manifest)} damage variants in {OUT_DIR}")
    return manifest


if __name__ == '__main__':
    manifest = generate()
    manifest_path = os.path.join(OUT_DIR, 'manifest.json')
    with open(manifest_path, 'w') as f:
        json.dump(manifest, f, indent=2)
    print(f"Manifest saved to {manifest_path}")
