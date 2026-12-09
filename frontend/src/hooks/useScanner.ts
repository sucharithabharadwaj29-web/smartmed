import { useState, useRef, useCallback, useEffect } from 'react';
import { BrowserMultiFormatReader, NotFoundException } from '@zxing/library';
import { decodeBarcode, preprocessMultiframeApi, checkPreprocessHealth } from '../services/api';
import type { EnhancedScanResult } from '../services/api';
import type { ScanResult } from '../types';

export type ScannerState = 'idle' | 'requesting' | 'active' | 'processing' | 'success' | 'error';

/**
 * Multi-frame fallback status.
 *  idle         — no fallback in progress
 *  capturing    — grabbing frames from the live video element
 *  processing   — frames submitted to the OpenCV multi-frame endpoint
 *  done         — fallback completed (success or failure handled by caller)
 *  unavailable  — preprocessing service is not running
 */
export type FallbackState = 'idle' | 'capturing' | 'processing' | 'done' | 'unavailable';

interface UseScannerOptions {
  sessionId?: string;
  onResult?: (result: ScanResult | EnhancedScanResult) => void;
  onError?: (error: string) => void;
}

// Fallback tuning
const FALLBACK_DELAY_MS   = 2500;  // ZXing must fail for this long before fallback
const FALLBACK_FRAMES     = 5;     // frames captured
const FRAME_INTERVAL_MS   = 160;   // between frame grabs
const FALLBACK_COOLDOWN_MS = 10000; // wait after a failed fallback before retrying

export function useScanner(options: UseScannerOptions = {}) {
  const [state, setScannerState] = useState<ScannerState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [activeCameraId, setActiveCameraId] = useState<string | undefined>(undefined);
  const [lastResult, setLastResult] = useState<ScanResult | EnhancedScanResult | null>(null);
  const [fallback, setFallback] = useState<FallbackState>('idle');
  const [serviceAvailable, setServiceAvailable] = useState<boolean | null>(null);

  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanningRef = useRef(false);
  const lastScannedRef = useRef<string>('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Multi-frame fallback refs
  const scanStartRef     = useRef<number>(0);
  const fallbackActiveRef = useRef(false);
  const cooldownUntilRef  = useRef<number>(0);
  const resultBlockUntilRef = useRef<number>(0);   // suppress double-report after a success
  const serviceAvailRef   = useRef<boolean | null>(null);
  const fallbackTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const RESULT_BLOCK_MS = 4000;   // after a successful scan, block re-triggers briefly

  const getReader = useCallback(() => {
    if (!readerRef.current) {
      readerRef.current = new BrowserMultiFormatReader();
    }
    return readerRef.current;
  }, []);

  const clearFallbackTimers = useCallback(() => {
    fallbackTimersRef.current.forEach((t) => clearTimeout(t));
    fallbackTimersRef.current = [];
  }, []);

  const resetFallback = useCallback(() => {
    clearFallbackTimers();
    fallbackActiveRef.current = false;
    scanStartRef.current = performance.now();
    cooldownUntilRef.current = 0;
    setFallback('idle');
  }, [clearFallbackTimers]);

  const stopScanner = useCallback(() => {
    scanningRef.current = false;
    clearFallbackTimers();
    fallbackActiveRef.current = false;
    if (readerRef.current) {
      try { readerRef.current.reset(); } catch { /* ignore */ }
    }
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setScannerState('idle');
    setFallback('idle');
  }, [clearFallbackTimers]);

  const listCameras = useCallback(async () => {
    try {
      const reader = getReader();
      const devices = await reader.listVideoInputDevices();
      setCameras(devices);
      return devices;
    } catch {
      return [];
    }
  }, [getReader]);

  // ── Multi-frame fallback: capture frames from the LIVE video element ────
  const captureFrames = useCallback(async (): Promise<string[] | null> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return null;

    const canvas = document.createElement('canvas');
    // Cap frame size to keep payload reasonable (~640px max side)
    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    canvas.width  = Math.round(video.videoWidth  * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const frames: string[] = [];
    for (let i = 0; i < FALLBACK_FRAMES; i++) {
      if (!scanningRef.current || fallbackActiveRef.current !== true) break; // aborted
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.85));
      if (i < FALLBACK_FRAMES - 1) {
        await new Promise<void>((resolve) => {
          fallbackTimersRef.current.push(setTimeout(resolve, FRAME_INTERVAL_MS));
        });
      }
    }
    return frames.length >= 2 ? frames : null;
  }, []);

  const runMultiframeFallback = useCallback(async () => {
    if (fallbackActiveRef.current || !scanningRef.current) return;
    if (performance.now() < cooldownUntilRef.current) return;
    if (serviceAvailRef.current === false) { setFallback('unavailable'); return; }
    if (serviceAvailRef.current === null) return; // health check still pending

    fallbackActiveRef.current = true;
    setFallback('capturing');

    try {
      const frames = await captureFrames();
      if (!frames || !scanningRef.current) {
        // Camera stopped mid-capture or too few frames
        fallbackActiveRef.current = false;
        setFallback('idle');
        return;
      }

      setFallback('processing');
      const result = await preprocessMultiframeApi({
        frames,
        scanMethod: 'camera',
        sessionId: options.sessionId,
      });

      if (!scanningRef.current) {
        fallbackActiveRef.current = false;
        return; // camera stopped while request was in flight — discard
      }

      if (result.success && result.medicine) {
        resultBlockUntilRef.current = performance.now() + RESULT_BLOCK_MS; // block ZXing double-report
        lastScannedRef.current = `mf:${result.gs1Data?.gtin ?? ''}:${result.gs1Data?.batchNumber ?? ''}`;
        setLastResult(result);
        setScannerState('success');
        setFallback('done');
        options.onResult?.(result);
      } else {
        // Failed — show classification guidance, apply cooldown, keep scanning
        cooldownUntilRef.current = performance.now() + FALLBACK_COOLDOWN_MS;
        setFallback('done');
        if (result.service_unavailable) {
          serviceAvailRef.current = false;
          setServiceAvailable(false);
          setFallback('unavailable');
        } else {
          // Surface the classified error (guidance) via the result card,
          // but do NOT flip to 'error' state — camera keeps running.
          options.onResult?.(result);
        }
      }
    } catch (err) {
      cooldownUntilRef.current = performance.now() + FALLBACK_COOLDOWN_MS;
      setFallback('done');
      const msg = err instanceof Error ? err.message : 'Multi-frame enhancement failed';
      setError(msg);
      options.onError?.(msg);
    } finally {
      fallbackActiveRef.current = false;
    }
  }, [captureFrames, options]);

  const maybeFallback = useCallback(() => {
    if (!scanningRef.current) return;
    if (performance.now() < resultBlockUntilRef.current) return;
    if (fallbackActiveRef.current) return;
    if (performance.now() - scanStartRef.current < FALLBACK_DELAY_MS) return;
    if (performance.now() < cooldownUntilRef.current) return;
    if (serviceAvailRef.current === false) return;
    void runMultiframeFallback();
  }, [runMultiframeFallback]);

  const startCamera = useCallback(
    async (videoElement: HTMLVideoElement, cameraId?: string) => {
      videoRef.current = videoElement;
      setScannerState('requesting');
      setError(null);
      lastScannedRef.current = '';
      resultBlockUntilRef.current = 0;
      scanStartRef.current = performance.now();
      cooldownUntilRef.current = 0;
      setFallback('idle');

      // Probe preprocessing service availability once per camera start
      if (serviceAvailRef.current === null) {
        void checkPreprocessHealth().then(({ available }) => {
          serviceAvailRef.current = available;
          setServiceAvailable(available);
          if (!available) setFallback('unavailable');
        });
      }

      try {
        const devices = await listCameras();
        // Prefer rear camera on mobile
        let selectedId = cameraId;
        if (!selectedId && devices.length > 0) {
          const rear = devices.find(
            (d) => d.label.toLowerCase().includes('back') || d.label.toLowerCase().includes('rear')
          );
          selectedId = rear?.deviceId || devices[devices.length - 1].deviceId;
        }
        setActiveCameraId(selectedId);

        const reader = getReader();
        scanningRef.current = true;
        setScannerState('active');

        reader.decodeFromVideoDevice(selectedId || null, videoElement, async (result, err) => {
          if (!scanningRef.current) return;
          if (performance.now() < resultBlockUntilRef.current) return; // just reported a result

          if (result) {
            const raw = result.getText();
            // Duplicate scan prevention: ignore same code within 3 seconds
            if (raw === lastScannedRef.current) return;
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => { lastScannedRef.current = ''; }, 3000);
            lastScannedRef.current = raw;

            const format = result.getBarcodeFormat();
            // zxing format: 11 = QR_CODE, 5 = DATA_MATRIX
            const symbology =
              format === 11 ? 'QR_CODE' : format === 5 ? 'DATA_MATRIX' : 'UNKNOWN';

            resultBlockUntilRef.current = performance.now() + RESULT_BLOCK_MS;
            setScannerState('processing');
            try {
              const scanResult = await decodeBarcode({
                rawData: raw,
                symbology,
                scanMethod: 'camera',
                sessionId: options.sessionId,
              });
              if (!scanningRef.current) return; // camera stopped mid-request
              setLastResult(scanResult);
              setScannerState('success');
              options.onResult?.(scanResult);
            } catch (apiError) {
              const msg = apiError instanceof Error ? apiError.message : 'API error';
              setError(msg);
              setScannerState('error');
              options.onError?.(msg);
              resultBlockUntilRef.current = 0;  // allow retry
            }
          } else if (err instanceof NotFoundException) {
            // Normal "no barcode in this frame" — candidate trigger for the
            // multi-frame fallback once ZXing has failed for long enough.
            maybeFallback();
          } else if (err) {
            console.debug('Scanner:', err.message);
          }
        });
      } catch (err) {
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Camera access denied. Please allow camera permissions.'
            : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No camera found on this device.'
            : err instanceof Error
            ? err.message
            : 'Failed to start camera';
        setError(msg);
        setScannerState('error');
        options.onError?.(msg);
      }
    },
    [getReader, listCameras, options, maybeFallback]
  );

  const switchCamera = useCallback(
    async (videoElement: HTMLVideoElement) => {
      if (cameras.length < 2) return;
      const currentIndex = cameras.findIndex((c) => c.deviceId === activeCameraId);
      const nextIndex = (currentIndex + 1) % cameras.length;
      const nextId = cameras[nextIndex].deviceId;
      stopScanner();
      setTimeout(() => startCamera(videoElement, nextId), 300);
    },
    [cameras, activeCameraId, stopScanner, startCamera]
  );

  const uploadImage = useCallback(
    async (file: File): Promise<ScanResult> => {
      setScannerState('processing');
      setError(null);

      try {
        const reader = getReader();
        const imageUrl = URL.createObjectURL(file);
        const result = await reader.decodeFromImageUrl(imageUrl);
        URL.revokeObjectURL(imageUrl);

        const raw = result.getText();
        const format = result.getBarcodeFormat();
        const symbology =
          format === 11 ? 'QR_CODE' : format === 5 ? 'DATA_MATRIX' : 'UNKNOWN';

        const scanResult = await decodeBarcode({
          rawData: raw,
          symbology,
          scanMethod: 'upload',
          sessionId: options.sessionId,
        });

        setLastResult(scanResult);
        setScannerState('success');
        options.onResult?.(scanResult);
        return scanResult;
      } catch (err) {
        let msg: string;
        if (err instanceof NotFoundException) {
          msg = 'No barcode found in the image. Please ensure the QR or DataMatrix code is clear and well-lit.';
        } else if (err instanceof Error) {
          msg = err.message;
        } else {
          msg = 'Failed to process image';
        }
        setError(msg);
        setScannerState('error');
        options.onError?.(msg);
        const failResult: ScanResult = { success: false, error: msg };
        return failResult;
      }
    },
    [getReader, options]
  );

  const reset = useCallback(() => {
    setScannerState('idle');
    setError(null);
    setLastResult(null);
    lastScannedRef.current = '';
    resultBlockUntilRef.current = 0;
    resetFallback();
  }, [resetFallback]);

  useEffect(() => {
    return () => {
      stopScanner();
      if (debounceRef.current) clearTimeout(debounceRef.current);
      clearFallbackTimers();
    };
  }, [stopScanner, clearFallbackTimers]);

  return {
    state,
    error,
    cameras,
    activeCameraId,
    lastResult,
    fallback,
    serviceAvailable,
    startCamera,
    stopScanner,
    switchCamera,
    uploadImage,
    reset,
  };
}
