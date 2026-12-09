import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw, FlipHorizontal2, CheckCircle, Loader2 } from 'lucide-react';
import { useScanner } from '../../hooks/useScanner';
import type { ScanResult } from '../../types';
import { ErrorAlert } from '../ui/ErrorAlert';

interface CameraScannerProps {
  sessionId?: string;
  onResult: (result: ScanResult) => void;
}

export function CameraScanner({ sessionId, onResult }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  const { state, error, cameras, startCamera, stopScanner, switchCamera, reset } = useScanner({
    sessionId,
    onResult,
  });

  const handleStart = async () => {
    if (!videoRef.current) return;
    setStarted(true);
    await startCamera(videoRef.current);
  };

  const handleStop = () => {
    stopScanner();
    setStarted(false);
  };

  const handleSwitch = async () => {
    if (!videoRef.current) return;
    await switchCamera(videoRef.current);
  };

  const handleRetry = async () => {
    reset();
    if (!videoRef.current) return;
    setStarted(true);
    await startCamera(videoRef.current);
  };

  useEffect(() => {
    return () => { stopScanner(); };
  }, [stopScanner]);

  const isActive = state === 'active' || state === 'processing';
  const isProcessing = state === 'processing';
  const isSuccess = state === 'success';

  return (
    <div className="space-y-4">
      {/* Video container */}
      <div className="relative bg-slate-900 rounded-2xl overflow-hidden aspect-[4/3] max-h-[400px]">
        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          autoPlay
          playsInline
          muted
        />

        {/* Idle overlay */}
        {!started && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center">
              <Camera className="w-8 h-8 text-white" />
            </div>
            <p className="text-white/80 text-sm font-medium">Camera not started</p>
            <button onClick={handleStart} className="btn-primary">
              <Camera className="w-4 h-4" />
              Start Camera
            </button>
          </div>
        )}

        {/* Requesting permissions */}
        {state === 'requesting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900/80">
            <Loader2 className="w-8 h-8 text-brand-400 animate-spin" />
            <p className="text-white/80 text-sm">Requesting camera access…</p>
          </div>
        )}

        {/* Scanner viewfinder */}
        {isActive && (
          <div className="scanner-overlay">
            <div className="scanner-frame">
              <span className="scanner-corner-tr" />
              <span className="scanner-corner-bl" />
              {!isProcessing && <div className="scan-line top-[10%]" />}
              {isProcessing && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="bg-black/50 rounded-xl px-3 py-2 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 text-white animate-spin" />
                    <span className="text-white text-xs font-medium">Processing…</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Success flash */}
        {isSuccess && (
          <div className="absolute inset-0 flex items-center justify-center bg-success-500/20 animate-fade-in">
            <div className="w-16 h-16 rounded-full bg-success-500 flex items-center justify-center">
              <CheckCircle className="w-9 h-9 text-white" />
            </div>
          </div>
        )}

        {/* Error overlay */}
        {state === 'error' && started && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-900/80 p-4">
            <CameraOff className="w-10 h-10 text-danger-400" />
            <p className="text-white/80 text-sm text-center">{error}</p>
            <button onClick={handleRetry} className="btn-secondary btn-sm">
              <RefreshCw className="w-3.5 h-3.5" />
              Try Again
            </button>
          </div>
        )}

        {/* Controls overlay (top-right) */}
        {isActive && (
          <div className="absolute top-3 right-3 flex gap-2">
            {cameras.length > 1 && (
              <button
                onClick={handleSwitch}
                className="w-8 h-8 rounded-lg bg-black/40 hover:bg-black/60 text-white flex items-center justify-center transition-colors"
                title="Switch camera"
              >
                <FlipHorizontal2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={handleStop}
              className="w-8 h-8 rounded-lg bg-black/40 hover:bg-black/60 text-white flex items-center justify-center transition-colors"
              title="Stop camera"
            >
              <CameraOff className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Instructions */}
      {isActive && !isProcessing && (
        <p className="text-xs text-slate-500 text-center animate-fade-in">
          Point the camera at a QR code or GS1 DataMatrix on the medicine packaging
        </p>
      )}

      {/* Error below video */}
      {state === 'error' && error && !started && (
        <ErrorAlert message={error} />
      )}
    </div>
  );
}
