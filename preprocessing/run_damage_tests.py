"""
SmartMed Damage Tolerance Evaluation
=====================================
Runs the full preprocessing pipeline on every damaged variant and
records whether the barcode was recovered, which pipeline stage succeeded,
and how long it took. Produces a JSON results file and a printed summary.

Usage:
    python run_damage_tests.py

Output:
    backend/test-barcodes/damaged/results.json
    printed summary table
"""

import os
import sys
import json
import time
import io
import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from preprocess_service import run_pipeline

DAMAGED_DIR = os.path.join(os.path.dirname(__file__), '..', 'backend', 'test-barcodes', 'damaged')


def load_bgr(path: str) -> np.ndarray:
    pil = Image.open(path).convert('RGB')
    return cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)


def run_evaluation():
    manifest_path = os.path.join(DAMAGED_DIR, 'manifest.json')
    if not os.path.exists(manifest_path):
        print("manifest.json not found — run generate_damage_tests.py first")
        sys.exit(1)

    with open(manifest_path) as f:
        manifest = json.load(f)

    results = []
    summary: dict[str, dict] = {}  # damage_type -> {tried, succeeded, expected_success}

    print(f"\n{'='*72}")
    print(f"SmartMed Damage Tolerance Evaluation — {len(manifest)} test cases")
    print(f"{'='*72}")
    print(f"{'Variant':<45} {'Expected':<10} {'Result':<10} {'Stage':<25} {'ms':>6}")
    print(f"{'-'*72}")

    for entry in manifest:
        variant_path = os.path.join(DAMAGED_DIR, entry['variant'])
        if not os.path.exists(variant_path):
            print(f"  MISSING: {entry['variant']}")
            continue

        img_bgr = load_bgr(variant_path)
        t0 = time.perf_counter()
        pipeline_result = run_pipeline(img_bgr, t0)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)

        success = pipeline_result.get('success', False)
        stage = pipeline_result.get('winning_stage', '-') if success else '-'
        decoded_text = pipeline_result.get('text', '') if success else ''

        expected = entry['expected_success']
        result_label = 'PASS' if success else 'FAIL'
        expected_label = 'expect_ok' if expected else 'expect_fail'

        # Flag unexpected outcomes
        flag = ''
        if success and not expected:
            flag = ' <BETTER>'     # recovered beyond ECC expectation
        elif not success and expected:
            flag = ' <MISSED>'     # expected to decode but didn't

        variant_short = entry['variant'][-44:]
        print(f"{variant_short:<45} {expected_label:<10} {result_label:<10} {stage:<25} {elapsed_ms:>6}{flag}")

        result_entry = {
            **entry,
            "success": success,
            "decoded_text": decoded_text,
            "winning_stage": stage,
            "time_ms": elapsed_ms,
            "flag": flag.strip(),
            "variants_tried": pipeline_result.get('variants_tried', 0),
        }
        results.append(result_entry)

        # Accumulate per-damage-type stats
        dmg = entry['damage_type']
        if dmg not in summary:
            summary[dmg] = {"tried": 0, "succeeded": 0, "expected_success": expected, "notes": entry['notes']}
        summary[dmg]['tried'] += 1
        if success:
            summary[dmg]['succeeded'] += 1

    # Print summary table by damage type
    print(f"\n{'='*72}")
    print(f"{'Damage Type':<30} {'Recovered':>10} {'Total':>7} {'Rate':>7}  {'Expected'}  Notes")
    print(f"{'-'*72}")

    total_tried = total_ok = 0
    for dmg_type, s in sorted(summary.items()):
        rate = f"{100*s['succeeded']//s['tried']}%" if s['tried'] else '-'
        exp = 'YES' if s['expected_success'] else 'NO '
        print(f"{dmg_type:<30} {s['succeeded']:>10} {s['tried']:>7} {rate:>7}  {exp}        {s['notes'][:30]}")
        total_tried += s['tried']
        total_ok += s['succeeded']

    overall_rate = f"{100*total_ok//total_tried}%" if total_tried else '-'
    print(f"\n{'Overall':<30} {total_ok:>10} {total_tried:>7} {overall_rate:>7}")
    print(f"{'='*72}\n")

    # Save results
    results_path = os.path.join(DAMAGED_DIR, 'results.json')
    with open(results_path, 'w') as f:
        json.dump({
            "summary": summary,
            "total_tried": total_tried,
            "total_succeeded": total_ok,
            "overall_rate_pct": round(100 * total_ok / total_tried) if total_tried else 0,
            "results": results,
        }, f, indent=2)

    print(f"Full results saved to {results_path}")
    return results


if __name__ == '__main__':
    run_evaluation()
