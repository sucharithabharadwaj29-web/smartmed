import json, os

results_path = os.path.join(os.path.dirname(__file__),
    '..', 'backend', 'test-barcodes', 'damaged', 'results.json')
with open(results_path) as f:
    data = json.load(f)

results = data['results']

original_times = [r['time_ms'] for r in results if r.get('winning_stage') == 'original']
enhanced_times = [r['time_ms'] for r in results if r['success'] and r.get('winning_stage') != 'original']
fail_times     = [r['time_ms'] for r in results if not r['success']]

def avg(lst):    return round(sum(lst)/len(lst), 1) if lst else 0
def med(lst):
    s = sorted(lst); n = len(s)
    return round(s[n//2], 1) if s else 0

print("Timing statistics:")
print(f"  Original-stage pass: n={len(original_times)}  avg={avg(original_times)}ms  median={med(original_times)}ms")
print(f"  Pipeline-recovered:  n={len(enhanced_times)}  avg={avg(enhanced_times)}ms  median={med(enhanced_times)}ms")
print(f"  Failed all variants: n={len(fail_times)}  avg={avg(fail_times)}ms  median={med(fail_times)}ms")

total_s   = data['total_succeeded']
total_t   = data['total_tried']
overall   = data['overall_rate_pct']
print(f"\nOverall: {total_s}/{total_t} = {overall}%")
