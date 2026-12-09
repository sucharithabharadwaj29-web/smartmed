import { Link } from 'react-router-dom';
import {
  CheckCircle2, XCircle, AlertCircle, Lightbulb,
  Pill, Hash, Building2, Scan, ArrowRight,
  Layers, Scissors, Eye, Aperture
} from 'lucide-react';
import type { ScanResult } from '../../types';
import { ExpiryBadge } from '../ui/ExpiryBadge';

interface ScanResultCardProps {
  result: ScanResult;
  onScanAgain: () => void;
}

// ── Error-type configuration ──────────────────────────────────────────────────
type ErrorType = NonNullable<ScanResult['error_type']>;

const ERROR_CONFIG: Record<ErrorType, {
  icon: React.ElementType;
  title: string;
  color: string;
  bg: string;
  tip: string;
}> = {
  GLARE_DETECTED: {
    icon: Aperture,
    title: 'Glare Detected',
    color: 'text-warning-700',
    bg: 'bg-warning-50 border-warning-200',
    tip: 'Change the phone angle or move to softer, indirect lighting.',
  },
  SEVERE_DISTORTION: {
    icon: Layers,
    title: 'Packaging Distorted',
    color: 'text-warning-700',
    bg: 'bg-warning-50 border-warning-200',
    tip: 'Flatten the blister strip against a hard surface and scan again.',
  },
  BARCODE_STRUCTURE_MISSING: {
    icon: Scissors,
    title: 'Barcode Physically Damaged',
    color: 'text-danger-700',
    bg: 'bg-danger-50 border-danger-200',
    tip: 'Part of the barcode is torn or cut. Find another intact strip to scan.',
  },
  LOCALISATION_FAILED: {
    icon: Eye,
    title: 'Barcode Not Found',
    color: 'text-slate-700',
    bg: 'bg-slate-50 border-slate-200',
    tip: 'Move closer and ensure the entire barcode fits in the frame.',
  },
  UNREADABLE: {
    icon: XCircle,
    title: 'Barcode Unreadable',
    color: 'text-danger-700',
    bg: 'bg-danger-50 border-danger-200',
    tip: 'Try better lighting or a different barcode strip.',
  },
};

export function ScanResultCard({ result, onScanAgain }: ScanResultCardProps) {
  if (result.success && result.medicine) {
    const { medicine, gs1Data } = result;
    return (
      <div className="card p-5 animate-slide-up space-y-4">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-success-50 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5 text-success-600" />
          </div>
          <div>
            <p className="text-xs text-success-600 font-medium">Medicine Identified</p>
            <h3 className="font-display font-bold text-slate-900 text-lg leading-tight">{medicine.name}</h3>
          </div>
        </div>

        {/* Expiry status */}
        <div className={`rounded-xl px-4 py-3 flex items-center justify-between
          ${medicine.expiryStatus === 'expired' ? 'bg-danger-50 border border-danger-200'
           : medicine.expiryStatus === 'expiring_soon' ? 'bg-warning-50 border border-warning-200'
           : 'bg-success-50 border border-success-200'}`}
        >
          <div>
            <p className="text-xs text-slate-500">Expiry Date</p>
            <p className="font-semibold text-slate-800">
              {new Date(medicine.expiryDate).toLocaleDateString('en-IN', {
                day: 'numeric', month: 'long', year: 'numeric',
              })}
            </p>
          </div>
          <ExpiryBadge medicine={medicine} size="md" />
        </div>

        {/* Key details */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-sm">
            <Pill className="w-4 h-4 text-slate-400" />
            <span className="text-slate-500 w-20 shrink-0">Form</span>
            <span className="font-medium text-slate-700">{medicine.dosageForm} · {medicine.strength}</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Building2 className="w-4 h-4 text-slate-400" />
            <span className="text-slate-500 w-20 shrink-0">Maker</span>
            <span className="font-medium text-slate-700 truncate">{medicine.manufacturer}</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Hash className="w-4 h-4 text-slate-400" />
            <span className="text-slate-500 w-20 shrink-0">Batch</span>
            <span className="font-mono text-slate-700">{medicine.batchNumber}</span>
          </div>
          {gs1Data?.gtin && (
            <div className="flex items-center gap-2 text-sm">
              <Scan className="w-4 h-4 text-slate-400" />
              <span className="text-slate-500 w-20 shrink-0">GTIN</span>
              <span className="font-mono text-xs text-slate-600">{gs1Data.gtin}</span>
            </div>
          )}
        </div>

        {medicine.isTestData && (
          <p className="text-xs text-warning-600 bg-warning-50 rounded-lg px-3 py-2">
            ⚠ Synthetic test record — not a real pharmaceutical record
          </p>
        )}

        {/* Actions */}
        <div className="flex gap-3 pt-1">
          <button onClick={onScanAgain} className="btn-secondary flex-1">
            <Scan className="w-4 h-4" />
            Scan Again
          </button>
          <Link to={`/medicines/${medicine._id}`} className="btn-primary flex-1">
            Full Details
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  // ── Failure card ───────────────────────────────────────────────────────────
  const errorType  = result.error_type;
  const cfg        = errorType ? ERROR_CONFIG[errorType] : null;
  const isNotFound = !errorType && (
    result.error?.toLowerCase().includes('no medicine') ||
    result.error?.toLowerCase().includes('not found')
  );

  if (cfg) {
    const Icon = cfg.icon;
    return (
      <div className="card p-5 animate-slide-up space-y-4">
        {/* Error header */}
        <div className={`rounded-xl border p-4 ${cfg.bg}`}>
          <div className="flex items-center gap-3 mb-2">
            <Icon className={`w-5 h-5 ${cfg.color} shrink-0`} />
            <p className={`font-semibold text-sm ${cfg.color}`}>{cfg.title}</p>
          </div>
          {result.error && (
            <p className="text-xs text-slate-600">{result.error}</p>
          )}
        </div>

        {/* Actionable guidance */}
        <div className="flex items-start gap-2.5 rounded-xl bg-brand-50 border border-brand-100 p-3">
          <Lightbulb className="w-4 h-4 text-brand-500 shrink-0 mt-0.5" />
          <p className="text-xs text-brand-700">{cfg.tip}</p>
        </div>

        {result.details && result.details.length > 0 && (
          <ul className="text-xs text-slate-500 space-y-1 pl-2">
            {result.details.map((d, i) => <li key={i}>• {d}</li>)}
          </ul>
        )}

        <button onClick={onScanAgain} className="btn-secondary w-full">
          <Scan className="w-4 h-4" />
          Try Again
        </button>
      </div>
    );
  }

  // Generic not-found / unclassified error
  return (
    <div className="card p-5 animate-slide-up space-y-4">
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center
          ${isNotFound ? 'bg-warning-50' : 'bg-danger-50'}`}>
          {isNotFound
            ? <AlertCircle className="w-5 h-5 text-warning-600" />
            : <XCircle className="w-5 h-5 text-danger-600" />
          }
        </div>
        <div>
          <p className={`text-sm font-semibold ${isNotFound ? 'text-warning-700' : 'text-danger-700'}`}>
            {isNotFound ? 'Medicine Not Found' : 'Scan Failed'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{result.error}</p>
        </div>
      </div>

      {result.details && result.details.length > 0 && (
        <ul className="text-xs text-slate-500 space-y-1 pl-2">
          {result.details.map((d, i) => <li key={i}>• {d}</li>)}
        </ul>
      )}

      <button onClick={onScanAgain} className="btn-secondary w-full">
        <Scan className="w-4 h-4" />
        Try Again
      </button>
    </div>
  );
}
