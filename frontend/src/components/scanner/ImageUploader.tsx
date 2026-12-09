import { useRef, useState, useCallback } from 'react';
import { Upload, ImagePlus, X, Loader2, AlertCircle } from 'lucide-react';
import { useScanner } from '../../hooks/useScanner';
import type { ScanResult } from '../../types';

interface ImageUploaderProps {
  sessionId?: string;
  onResult: (result: ScanResult) => void;
}

const ACCEPTED = 'image/jpeg,image/png,image/webp,image/bmp,image/gif';
const MAX_MB = 10;

export function ImageUploader({ sessionId, onResult }: ImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const { state, error, uploadImage } = useScanner({ sessionId, onResult });

  const isProcessing = state === 'processing';

  const handleFile = useCallback(
    async (file: File) => {
      setLocalError(null);

      if (!file.type.startsWith('image/')) {
        setLocalError('Please upload an image file (JPEG, PNG, WEBP, BMP).');
        return;
      }
      if (file.size > MAX_MB * 1024 * 1024) {
        setLocalError(`File too large. Maximum size is ${MAX_MB} MB.`);
        return;
      }

      setFileName(file.name);
      const url = URL.createObjectURL(file);
      setPreview(url);

      const result = await uploadImage(file);
      onResult(result);
    },
    [uploadImage, onResult]
  );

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
  };

  const displayError = localError || error;

  return (
    <div className="space-y-4">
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
              <p className="font-medium text-slate-700 mb-1">
                Drop an image here or click to upload
              </p>
              <p className="text-sm text-slate-400">
                Supports JPEG, PNG, WEBP, BMP · Max {MAX_MB} MB
              </p>
            </div>
            <button
              type="button"
              className="btn-primary pointer-events-none"
              tabIndex={-1}
            >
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
            <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-8 h-8 text-white animate-spin" />
              <p className="text-white text-sm font-medium">Decoding barcode…</p>
            </div>
          )}

          {/* File info */}
          <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/60 p-3 flex items-center justify-between">
            <span className="text-white text-xs truncate max-w-[80%]">{fileName}</span>
            {!isProcessing && (
              <button
                onClick={handleClear}
                className="text-white/80 hover:text-white"
                aria-label="Clear image"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {displayError && (
        <div className="rounded-xl bg-danger-50 border border-danger-200 p-3 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-danger-500 mt-0.5 shrink-0" />
          <p className="text-sm text-danger-700">{displayError}</p>
        </div>
      )}

      <p className="text-xs text-slate-400 text-center">
        Upload a photo of the medicine packaging containing a QR or DataMatrix code
      </p>
    </div>
  );
}
