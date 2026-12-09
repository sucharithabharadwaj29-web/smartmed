# Phase 1 Audit Findings

## Existing pipeline strengths

- 72/90 cases (80%) already pass with the current pipeline.
- zxingcpp handles blur, rotation (up to 35°), noise, low contrast, and
  uneven illumination well, often at the `original` stage without any
  preprocessing needed.
- CLAHE+Otsu reliably recovers diagonal scratches and heavy noise.
- The NLMeans denoising stage works but is slow (160–300 ms).

## Actual failure modes

### 1. Contiguous right-side occlusion ≥ 20% (6 failures)
- **Root cause**: Not an image quality problem. ECC 200 interleaving
  cannot correct a contiguous block of lost codewords past ~18-19% of the
  symbol area. zxingcpp correctly refuses to guess.
- **Inpainting result**: Telea/NS inpainting at all tested radii (3–8px)
  FAILS. The inpainted region does not reconstruct valid module values.
- **Upscaling result**: 2×/3×/4× upscaling of the occluded image FAILS.
- **Verdict**: Physically unrecoverable at ≥20% contiguous right occlusion.
  This is not a pipeline gap — it is a fundamental ECC 200 limit.

### 2. 40-degree perspective distortion (1 failure — newly discovered)
- **Root cause**: The existing `find_quadrilateral` function fails to detect
  the barcode quadrilateral in this image because the perspective warp removes
  one clean corner of the DataMatrix. The contour detector finds no 4-sided
  polygon that passes area and shape filters.
- **Fix**: Improve perspective detection to handle cases where only 3 clean
  corners are available, or use Hough line detection as a fallback.

## Pipeline performance issues

### NLMeans denoising is the slowest stage (~160–300ms per call)
- Current params: h=7, tw=7, sw=21
- Faster params: h=5, tw=5, sw=15 → 123ms with identical decode result
- Recommendation: Use faster params. NLMeans is called even when the image
  is not actually noisy, wasting time.

### Unnecessary variant builds
- Variants are generated whether needed or not, before we know if the image
  is noisy or blurry.
- Recommendation: Add image quality gates (blur/noise measurement) to
  skip irrelevant stages.

## New scenarios verified working (not in original test suite)
- Torn labels (10–20% irregular edge): PASS
- Specular foil reflections (Gaussian hotspots): PASS  
- Perspective distortion (10–30°): PASS
- JPEG compression (quality 10–80): PASS
- Combined blur+contrast reduction: PASS
- L-shaped cuts (top+right simultaneous): PASS

## New failure found
- 40° extreme perspective distortion: FAIL (perspective corrector misses it)

## Improvements to implement

### High value
1. **Faster NLMeans params**: h=5, tw=5, sw=15 saves ~40% time with same quality.
2. **Glare/reflection suppression**: Inpaint bright hotspots (>245 intensity)
   before decode. Effective for small-radius hotspots (<40% coverage).
3. **Quality-gated variant selection**: Measure blur (Laplacian variance) and
   noise (std after smooth) to skip irrelevant stages.
4. **Improved perspective detection**: Use Hough lines as fallback when
   contour quadrilateral fails.
5. **Additional binarizer passes**: Try GlobalHistogram and FixedThreshold
   binarizers on the CLAHE image — cheap (3–6ms each), sometimes catches
   what LocalAverage misses.
6. **Multi-scale CLAHE**: Try tileGridSize=(4,4) in addition to (8,8) for
   fine-grained vs coarse contrast recovery.
7. **Torn label**: Add irregular-cut simulation to test dataset.

### Not worth implementing
- Inpainting of occluded DataMatrix regions: tested, doesn't work.
- Upscaling of partially-occluded symbols: tested, doesn't work.
- Cropping to visible region before decode: tested, doesn't work.
  (ECC 200 requires the complete symbol structure.)
