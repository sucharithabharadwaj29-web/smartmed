"""
Unit tests for the Python preprocessing pipeline.
Run with:  python -m pytest test_pipeline.py -v
Or:        python test_pipeline.py
"""

import sys
import os
import time
import io
import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from preprocess_service import (
    decode_image, run_pipeline, apply_clahe, apply_otsu,
    apply_adaptive_gaussian, apply_denoise_then_otsu,
    to_gray, gray_to_bgr, scale_to_target, invert_binary,
)
from generate_damage_tests import (
    load_bgr, gaussian_blur, add_gaussian_noise, reduce_contrast,
    uneven_illumination, add_scratch, partial_occlusion, cut_edge,
    rotate_image,
)

SRC_DIR = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes')


def load_test_image(name: str = 'medicine_1.png') -> np.ndarray:
    return load_bgr(os.path.join(SRC_DIR, name))


def run_test(label: str, fn, expected: bool) -> bool:
    result = fn()
    ok = result == expected
    status = 'OK' if ok else 'FAIL'
    print(f"  {status} {label}: got={result}, expected={expected}")
    return ok


# ---------------------------------------------------------------------------
# 1. Clean decode
# ---------------------------------------------------------------------------

def test_clean_decode():
    img = load_test_image()
    results = decode_image(img)
    assert len(results) > 0, "Clean image should decode"
    assert results[0]['valid']
    text = results[0]['text']
    assert '(01)' in text or text.startswith('01'), f"Unexpected text: {text}"
    print("  [OK] clean decode: OK")
    return True


# ---------------------------------------------------------------------------
# 2. Preprocessing transforms don't crash
# ---------------------------------------------------------------------------

def test_preprocessing_transforms():
    img = load_test_image()
    gray = to_gray(img)
    passed = True

    transforms = [
        ("clahe",              lambda: apply_clahe(gray)),
        ("otsu",               lambda: apply_otsu(gray)),
        ("adaptive_gauss",     lambda: apply_adaptive_gaussian(gray)),
        ("denoise_otsu",       lambda: apply_denoise_then_otsu(gray)),
        ("scale_up",           lambda: scale_to_target(img, 400)),
        ("invert",             lambda: invert_binary(apply_otsu(gray))),
    ]

    for name, fn in transforms:
        try:
            result = fn()
            assert result is not None and result.size > 0
            print(f"  [OK] transform {name}: shape={result.shape}")
        except Exception as e:
            print(f"  [FAIL] transform {name}: EXCEPTION {e}")
            passed = False

    return passed


# ---------------------------------------------------------------------------
# 3. Damaged images — expected outcomes match evaluation results
# ---------------------------------------------------------------------------

def test_damage_scenarios():
    img = load_test_image()
    np.random.seed(42)
    passed = True

    scenarios = [
        # (label, transform, should_succeed)
        ("blur mild",          lambda: gaussian_blur(img, 3),                    True),
        ("blur heavy",         lambda: gaussian_blur(img, 11),                   True),   # zxingcpp handles
        ("noise light",        lambda: add_gaussian_noise(img, 15),              True),
        ("noise heavy",        lambda: add_gaussian_noise(img, 60),              True),   # pipeline recovers
        ("contrast low",       lambda: reduce_contrast(img, 0.4),                True),
        ("uneven illum",       lambda: uneven_illumination(img),                 True),
        ("scratch horiz",      lambda: add_scratch(img, 'horizontal'),           True),
        ("scratch diag",       lambda: add_scratch(img, 'diagonal'),             True),
        ("cut 10%",            lambda: cut_edge(img, 0.10),                      True),
        ("occlusion 25%",      lambda: partial_occlusion(img, 0.25),             False),  # exceeds ECC
        ("occlusion 50%",      lambda: partial_occlusion(img, 0.50),             False),  # definitely fails
    ]

    for label, transform_fn, expected in scenarios:
        np.random.seed(42)
        damaged = transform_fn()
        t0 = time.perf_counter()
        result = run_pipeline(damaged, t0)
        success = result.get('success', False)
        stage = result.get('winning_stage', '-')

        if success == expected:
            print(f"  [OK] {label:<22}: success={success}  stage={stage}")
        else:
            if success and not expected:
                print(f"  [BETTR] {label:<22}: BETTER than expected (success=True, expected=False)")
            else:
                print(f"  [FAIL] {label:<22}: UNEXPECTED failure (success={success}, expected={expected})")
                passed = False

    return passed


# ---------------------------------------------------------------------------
# 4. Rotation handling
# ---------------------------------------------------------------------------

def test_rotations():
    img = load_test_image()
    passed = True
    for angle in [15, 45, 90, 180]:
        rotated = rotate_image(img, angle)
        t0 = time.perf_counter()
        result = run_pipeline(rotated, t0)
        ok = result.get('success', False)
        marker = 'OK' if ok else 'FAIL'
        print(f"  {marker} rotation {angle}°: success={ok}")
        if not ok:
            passed = False
    return passed


# ---------------------------------------------------------------------------
# 5. All 6 test barcodes decode cleanly
# ---------------------------------------------------------------------------

def test_all_clean_barcodes():
    passed = True
    for i in range(1, 7):
        img = load_test_image(f'medicine_{i}.png')
        results = decode_image(img)
        ok = len(results) > 0 and results[0]['valid']
        marker = 'OK' if ok else 'FAIL'
        text_preview = results[0]['text'][:40] if ok else 'NO DECODE'
        print(f"  [{marker}] medicine_{i}.png: {text_preview}")
        if not ok:
            passed = False
    return passed


# ---------------------------------------------------------------------------
# Runner
# ---------------------------------------------------------------------------

if __name__ == '__main__':
    suites = [
        ("All 6 clean barcodes decode",         test_all_clean_barcodes),
        ("Preprocessing transforms",            test_preprocessing_transforms),
        ("Clean image decode",                  test_clean_decode),
        ("Damage scenarios",                    test_damage_scenarios),
        ("Rotation handling",                   test_rotations),
    ]

    total_passed = 0
    total_failed = 0

    print("\n" + "=" * 60)
    print("SmartMed Preprocessing Pipeline Tests")
    print("=" * 60)

    for name, fn in suites:
        print(f"\n[{name}]")
        try:
            ok = fn()
            if ok:
                total_passed += 1
            else:
                total_failed += 1
        except Exception as exc:
            print(f"  [FAIL] EXCEPTION: {exc}")
            import traceback
            traceback.print_exc()
            total_failed += 1

    print("\n" + "=" * 60)
    print(f"Results: {total_passed} passed, {total_failed} failed")
    print("=" * 60)
    sys.exit(0 if total_failed == 0 else 1)
