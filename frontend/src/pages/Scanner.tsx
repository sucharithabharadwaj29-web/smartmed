import { useState, useRef } from 'react';
import { Camera, Upload, ChevronDown, Info, Sparkles } from 'lucide-react';
import { CameraScanner } from '../components/scanner/CameraScanner';
import { EnhancedImageUploader } from '../components/scanner/EnhancedImageUploader';
import { ScanResultCard } from '../components/scanner/ScanResultCard';
import { TestDataBanner } from '../components/ui/ErrorAlert';
import type { ScanResult } from '../types';
import type { EnhancedScanResult } from '../services/api';

type ScanMode = 'camera' | 'upload';

// Stable session ID per page load — groups scans in history
const SESSION_ID = `sess-${Math.random().toString(36).substring(2, 10)}`;

export function Scanner() {
  const [mode,      setMode]      = useState<ScanMode>('camera');
  const [result,    setResult]    = useState<ScanResult | null>(null);
  const [showInfo,  setShowInfo]  = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  const handleResult = (scanResult: ScanResult | EnhancedScanResult) => {
    setResult(scanResult);
    setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 150);
  };

  return (
    <div className="page-container max-w-2xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-bold text-slate-900">Medicine Scanner</h1>
        <p className="text-slate-500 mt-1">
          Scan QR or GS1 DataMatrix barcodes — including damaged or low-contrast packaging
        </p>
      </div>

      <TestDataBanner />

      {/* Mode selector */}
      <div className="flex bg-slate-100 rounded-2xl p-1 mt-5 gap-1">
        <button
          onClick={() => { setMode('camera'); setResult(null); }}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-all ${
            mode === 'camera'
              ? 'bg-white text-slate-900 shadow-card'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          <Camera className="w-4 h-4" />
          Camera
        </button>
        <button
          onClick={() => { setMode('upload'); setResult(null); }}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-all ${
            mode === 'upload'
              ? 'bg-white text-slate-900 shadow-card'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          <Upload className="w-4 h-4" />
          Upload Image
          {mode === 'upload' && (
            <span className="ml-1 flex items-center gap-0.5 text-xs text-teal-600 font-normal">
              <Sparkles className="w-3 h-3" />
              Enhanced
            </span>
          )}
        </button>
      </div>

      {/* Scanner */}
      <div className="mt-5">
        {mode === 'camera' ? (
          <CameraScanner sessionId={SESSION_ID} onResult={handleResult} />
        ) : (
          <EnhancedImageUploader sessionId={SESSION_ID} onResult={handleResult} />
        )}
      </div>

      {/* Result */}
      {result && (
        <div ref={resultRef} className="mt-5">
          <ScanResultCard result={result} onScanAgain={() => setResult(null)} />
        </div>
      )}

      {/* Info panel */}
      <div className="mt-6 card">
        <button
          onClick={() => setShowInfo(!showInfo)}
          className="w-full flex items-center justify-between p-4 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-2xl transition-colors"
        >
          <span className="flex items-center gap-2">
            <Info className="w-4 h-4 text-brand-500" />
            Supported code formats & enhancement details
          </span>
          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${showInfo ? 'rotate-180' : ''}`} />
        </button>
        {showInfo && (
          <div className="px-4 pb-4 text-sm text-slate-600 space-y-3 animate-fade-in">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="bg-brand-50 rounded-xl p-3">
                <p className="font-medium text-brand-800 mb-1">QR Code</p>
                <p className="text-xs text-brand-600">GS1 QR codes with GTIN, expiry, batch, serial AIs</p>
              </div>
              <div className="bg-teal-50 rounded-xl p-3">
                <p className="font-medium text-teal-800 mb-1">GS1 DataMatrix</p>
                <p className="text-xs text-teal-600">ECC 200 DataMatrix with FNC1 separators — common on blister packs</p>
              </div>
            </div>
            <div className="bg-teal-50 rounded-xl p-3 space-y-1.5">
              <p className="font-medium text-teal-800 text-xs flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                OpenCV Enhancement (Upload mode)
              </p>
              <p className="text-xs text-teal-700">
                If ZXing cannot decode the uploaded image, the Python OpenCV pipeline attempts up to 18
                preprocessing variants: grayscale, CLAHE, Otsu thresholding, adaptive thresholding,
                denoising, sharpening, perspective correction, and rotation.
              </p>
              <p className="text-xs text-teal-700">
                Experimentally confirmed: recovers blur, noise, low contrast, uneven illumination,
                scratches, and rotation. Cannot recover ≥20% contiguous occlusion or physical cuts
                that remove ECC 200 codewords.
              </p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-500 space-y-1">
              <p><strong>GS1 AIs parsed:</strong></p>
              <p><code className="bg-white px-1 rounded">(01)</code> GTIN – 14-digit product identifier</p>
              <p><code className="bg-white px-1 rounded">(17)</code> Expiry date – YYMMDD format</p>
              <p><code className="bg-white px-1 rounded">(10)</code> Batch/lot number</p>
              <p><code className="bg-white px-1 rounded">(21)</code> Serial number</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
