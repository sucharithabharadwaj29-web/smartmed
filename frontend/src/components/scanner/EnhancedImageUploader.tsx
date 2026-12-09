/**
 * EnhancedImageUploader
 * =====================
 * Drop-in replacement for ImageUploader that adds a two-pass decode strategy:
 *
 *   Pass 1: ZXing (browser-side, fast) — same as before
 *   Pass 2: Python OpenCV preprocessing service — triggered automatically
 *            when ZXing fails, if the service is available
 *
 * The UI distinguishes these states:
 *   idle → uploading → pass1_decoding → pass2_enhancing → done (success/fail)
 *
 * Pass 2 shows "Enhancing image…" with a stage indicator so the user
 * understands what is happening without being misled.
 *
 * If the Python service is unavailable, Pass 2 is skipped cleanly and
 * the standard "no barcode found" error is shown.
 */

import { useRef, useState, useCallback, useEffect } from 'react';
import {
  Upload, ImagePlus, X, Loader2, AlertCircle, CheckCircle2,
  Sparkles, FlaskConical, Info
} from 'lucide-react';
import { BrowserMultiFormatReader, NotFoundException } from '@zxing/library';
import { decodeBarcode, preprocessAndDecode, checkPreprocessHealth } from '../../services/api';
import type { EnhancedScanResult } from '../../services/api';

interface EnhancedImageUploaderProps {
  sessionId?: string;
  onResult: (result: EnhancedScanResult) => void;
}

type UploadState =
  | 'idle'
  | 'pass1_decoding'
  | 'pass2_enhancing'
  | 'done_success'
  | 'done_fail';

const ACCEPTED = 'image/jpeg,image/png,image/webp,image/bmp,image/gif';
const MAX_MB = 10;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function EnhancedImageUploader({ sessionId, onResult }: EnhancedImageUploaderProps) {
  const fileInputRef   = useRef<HTMLInputElement>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);

  const [uploadState,    setUploadState]    = useState<UploadState>('idle');
  const [preview,        setPreview]        = useState<string | null>(null);
  const [fileName,       setFileName]       = useState<string | null>(null);
  const [localError,     setLocalError]     = useState<string | null>(null);
  const [dragOver,       setDragOver]       = useState(false);
  const [serviceAvail,   setServiceAvail]   = useState<boolean | null>(null);
  const [enhanceStage,   setEnhanceStage]   = useState<string | null>(null);
  const [enhancedResult, setEnhancedResult] = useState<EnhancedScanResult | null>(null);

  // Probe service availability once on mount
  useEffect(() => {
    checkPreprocessHealth().then(({ available }) => setServiceAvail(available));
  }, []);

  const getZxingReader = useCallback(() => {
    if (!zxingReaderRef.current) {
      zxingReaderRef.current = new BrowserMultiFormatReader();
    }
    return zxingReaderRef.current;
  }, []);

  const handleFile = useCallback(async (file: File) => {
    setLocalError(null);
    setEnhancedResult(null);
    setEnhanceStage(null);

    if (!file.type.startsWith('image/')) {
      setLocalError('Please upload an image file (JPEG, PNG, WEBP, BMP).');
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setLocalError(`File too large. Maximum size is ${MAX_MB} MB.`);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    setFileName(file.name);

    // ── Pass 1: ZXing ──────────────────────────────────────────────────
    setUploadState('pass1_decoding');
    let zxingText: string | null = null;
    let zxingFormat: string | null = null;

    try {
      const reader = getZxingReader();
      const zxResult = await reader.decodeFromImageUrl(objectUrl);
      zxingText   = zxResult.getText();
      const fmt   = zxResult.getBarcodeFormat();
      zxingFormat = fmt === 11 ? 'QR_CODE' : fmt === 5 ? 'DATA_MATRIX' : 'UNKNOWN';
    } catch (err) {
      if (!(err instanceof NotFoundException)) {
        console.warn('ZXing error:', err);
      }
      // NotFoundException is expected when no barcode found — fall through to Pass 2
    }

    if (zxingText) {
      // ZXing succeeded — send to backend exactly like before
      const scanResult = await decodeBarcode({
        rawData:    zxingText,
        symbology:  (zxingFormat ?? 'UNKNOWN') as 'QR_CODE' | 'DATA_MATRIX' | 'UNKNOWN',
        scanMethod: 'upload',
        sessionId,
      });
      setUploadState(scanResult.success ? 'done_success' : 'done_fail');
      setEnhancedResult(scanResult);
      onResult(scanResult);
      return;
    }

    // ── Pass 2: Python preprocessing (only if service is available) ────
    if (serviceAvail === false) {
      setLocalError('No barcode found. Enhanced scanning service is not running — start the preprocessing service to enable damage-tolerant scanning.');
      setUploadState('done_fail');
      const failResult: EnhancedScanResult = { success: false, error: 'No barcode found in the image.' };
      onResult(failResult);
      return;
    }

    setUploadState('pass2_enhancing');
    setEnhanceStage('Reading image…');

    try {
      const base64 = await fileToBase64(file);
      setEnhanceStage('Applying OpenCV preprocessing pipeline…');

      const ppResult = await preprocessAndDecode({
        image:      base64,
        scanMethod: 'upload',
        sessionId,
      });

      if (ppResult.preprocessing?.winning_stage) {
        setEnhanceStage(`Decoded via: ${ppResult.preprocessing.winning_stage}`);
      }

      setEnhancedResult(ppResult);
      setUploadState(ppResult.success ? 'done_success' : 'done_fail');
      onResult(ppResult);

      if (!ppResult.success && ppResult.service_unavailable) {
        setLocalError('Enhanced scanning service is not available. Only standard scanning is active.');
        setServiceAvail(false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Enhanced scanning failed';
      setLocalError(msg);
      setUploadState('done_fail');
      onResult({ success: false, error: msg });
    }
  }, [getZxingReader, sessionId, serviceAvail, onResult]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const handleClear = () => {
    setPreview(null);
    setFileName(null);
    setLocalError(null);
    setUploadState('idle');
    setEnhancedResult(null);
    setEnhanceStage(null);
  };

  const isProcessing = uploadState === 'pass1_decoding' || uploadState === 'pass2_enhancing';
  const displayError = localError;

  const statusLabel: Record<UploadState, string> = {
    idle:            '',
    pass1_decoding:  'Decoding barcode…',
    pass2_enhancing: enhanceStage ?? 'Enhancing image with OpenCV…',
    done_success:    'Barcode identified ✓',
    done_fail:       'Scan complete',
  };

  return (
    <div className="space-y-4">
      {/* Service availability badge */}
      <div className="flex items-center gap-2 text-xs">
        <span className="text-slate-500 font-medium">Enhanced scanning:</span>
        {serviceAvail === null && <span className="text-slate-400">checking…</span>}
        {serviceAvail === true  && (
          <span className="flex items-center gap-1 text-teal-600 font-medium">
            <Sparkles className="w-3 h-3" />
            OpenCV active
          </span>
        )}
        {serviceAvail === false && (
          <span className="flex items-center gap-1 text-slate-400">
            <FlaskConical className="w-3 h-3" />
            Standard mode (run preprocessing service to enable)
          </span>
        )}
      </div>

      {!preview ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`relative border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all duration-200
            ${dragOver
              ? 'border-brand-400 bg-brand-50 scale-[1.01]'
              : 'border-slate-200 hover:border-brand-300 hover:bg-slate-50'
            }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED}
            onChange={handleInputChange}
            className="hidden"
          />
          <div className="flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center">
              <ImagePlus className="w-7 h-7 text-brand-500" />
            </div>
            <div>
              <p className="font-medium text-slate-700 mb-1">Drop an image here or click to upload</p>
              <p className="text-sm text-slate-400">JPEG, PNG, WEBP, BMP · Max {MAX_MB} MB</p>
            </div>
            <button type="button" className="btn-primary pointer-events-none" tabIndex={-1}>
              <Upload className="w-4 h-4" />
              Choose Image
            </button>
          </div>
        </div>
      ) : (
        <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
          <img src={preview} alt="Uploaded" className="w-full max-h-72 object-contain" />

          {/* Processing overlay */}
          {isProcessing && (
            <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-3 p-4">
              <Loader2 className="w-8 h-8 text-white animate-spin" />
              <p className="text-white text-sm font-medium text-center">
                {uploadState === 'pass2_enhancing' && (
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-teal-300" />
                    {statusLabel[uploadState]}
                  </span>
                )}
                {uploadState === 'pass1_decoding' && statusLabel[uploadState]}
              </p>
              {uploadState === 'pass2_enhancing' && (
                <p className="text-white/60 text-xs text-center">
                  Standard decode failed — trying OpenCV enhancement…
                </p>
              )}
            </div>
          )}

          {/* Success overlay */}
          {uploadState === 'done_success' && (
            <div className="absolute top-2 right-2">
              <div className="bg-success-500 rounded-full p-1">
                <CheckCircle2 className="w-5 h-5 text-white" />
              </div>
            </div>
          )}

          {/* File info bar */}
          <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/60 p-3 flex items-center justify-between">
            <span className="text-white text-xs truncate max-w-[80%]">{fileName}</span>
            {!isProcessing && (
              <button onClick={handleClear} className="text-white/80 hover:text-white" aria-label="Clear">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Enhancement details (shown after pass 2 completes) */}
      {enhancedResult?.preprocessing && (
        <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-teal-600" />
            <span className="text-xs font-semibold text-teal-700">OpenCV Enhancement Applied</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs text-teal-700">
            <span>Stage: <strong>{enhancedResult.preprocessing.winning_stage}</strong></span>
            <span>Variants: <strong>{enhancedResult.preprocessing.variants_tried}</strong></span>
            <span>Time: <strong>{enhancedResult.preprocessing.total_ms}ms</strong></span>
          </div>
        </div>
      )}

      {displayError && (
        <div className="rounded-xl bg-danger-50 border border-danger-200 p-3 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-danger-500 mt-0.5 shrink-0" />
          <p className="text-sm text-danger-700">{displayError}</p>
        </div>
      )}

      <div className="flex items-start gap-2 text-xs text-slate-400">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Tries standard ZXing decode first. If that fails and the OpenCV service is running,
          applies up to 18 image preprocessing variants (CLAHE, denoising, thresholding, rotation).
        </span>
      </div>
    </div>
  );
}
