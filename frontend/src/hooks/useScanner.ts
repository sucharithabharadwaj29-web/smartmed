import { useState, useRef, useCallback, useEffect } from 'react';
import { BrowserMultiFormatReader, NotFoundException } from '@zxing/library';
import { decodeBarcode } from '../services/api';
import type { ScanResult } from '../types';

export type ScannerState = 'idle' | 'requesting' | 'active' | 'processing' | 'success' | 'error';

interface UseScannerOptions {
  sessionId?: string;
  onResult?: (result: ScanResult) => void;
  onError?: (error: string) => void;
}

export function useScanner(options: UseScannerOptions = {}) {
  const [state, setScannerState] = useState<ScannerState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [activeCameraId, setActiveCameraId] = useState<string | undefined>(undefined);
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);

  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanningRef = useRef(false);
  const lastScannedRef = useRef<string>('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getReader = useCallback(() => {
    if (!readerRef.current) {
      readerRef.current = new BrowserMultiFormatReader();
    }
    return readerRef.current;
  }, []);

  const stopScanner = useCallback(() => {
    scanningRef.current = false;
    if (readerRef.current) {
      try { readerRef.current.reset(); } catch { /* ignore */ }
    }
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setScannerState('idle');
  }, []);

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

  const startCamera = useCallback(
    async (videoElement: HTMLVideoElement, cameraId?: string) => {
      videoRef.current = videoElement;
      setScannerState('requesting');
      setError(null);
      lastScannedRef.current = '';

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

            setScannerState('processing');
            try {
              const scanResult = await decodeBarcode({
                rawData: raw,
                symbology,
                scanMethod: 'camera',
                sessionId: options.sessionId,
              });
              setLastResult(scanResult);
              setScannerState('success');
              options.onResult?.(scanResult);
            } catch (apiError) {
              const msg = apiError instanceof Error ? apiError.message : 'API error';
              setError(msg);
              setScannerState('error');
              options.onError?.(msg);
            }
          } else if (err && !(err instanceof NotFoundException)) {
            // NotFoundException is normal when no barcode in frame — not an error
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
    [getReader, listCameras, options]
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
  }, []);

  useEffect(() => {
    return () => {
      stopScanner();
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [stopScanner]);

  return {
    state,
    error,
    cameras,
    activeCameraId,
    lastResult,
    startCamera,
    stopScanner,
    switchCamera,
    uploadImage,
    reset,
  };
}
