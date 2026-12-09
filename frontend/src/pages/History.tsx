import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock, CheckCircle, XCircle, Trash2, ChevronRight,
  Camera, Upload, QrCode, AlertCircle, RefreshCw
} from 'lucide-react';
import { getScanHistory, clearScanHistory } from '../services/api';
import type { ScanRecord, Medicine } from '../types';
import { PageLoading } from '../components/ui/LoadingSpinner';
import { EmptyState } from '../components/ui/EmptyState';
import toast from 'react-hot-toast';

const STATUS_CONFIG = {
  success: { icon: CheckCircle, color: 'text-success-600', bg: 'bg-success-50', label: 'Found' },
  not_found: { icon: AlertCircle, color: 'text-warning-600', bg: 'bg-warning-50', label: 'Not Found' },
  parse_error: { icon: XCircle, color: 'text-danger-500', bg: 'bg-danger-50', label: 'Parse Error' },
  invalid_code: { icon: XCircle, color: 'text-danger-500', bg: 'bg-danger-50', label: 'Invalid' },
  error: { icon: XCircle, color: 'text-danger-500', bg: 'bg-danger-50', label: 'Error' },
};

export function History() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getScanHistory(page, 15);
      setScans(data.scans);
      setTotalPages(data.pages);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load history');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);

  const handleClear = async () => {
    if (!window.confirm(`Delete all ${total} scan records? This cannot be undone.`)) return;
    setClearing(true);
    try {
      const deleted = await clearScanHistory();
      toast.success(`${deleted} scan records cleared`);
      setScans([]);
      setTotal(0);
      setTotalPages(1);
    } catch {
      toast.error('Failed to clear history');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="page-container max-w-3xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Scan History</h1>
          <p className="text-slate-500 mt-1">{total} scan records</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-secondary btn-sm">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {total > 0 && (
            <button
              onClick={handleClear}
              disabled={clearing}
              className="btn-danger btn-sm"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-danger-50 border border-danger-200 p-4 text-sm text-danger-700 mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <PageLoading />
      ) : scans.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No scan history yet"
          description="Your barcode scans will appear here after you use the scanner."
          action={<Link to="/scanner" className="btn-primary">Start Scanning</Link>}
        />
      ) : (
        <div className="space-y-3">
          {scans.map((scan) => {
            const cfg = STATUS_CONFIG[scan.status] ?? STATUS_CONFIG.error;
            const Icon = cfg.icon;
            const med = typeof scan.medicineId === 'object' ? scan.medicineId as Medicine : null;
            const methodIcon = scan.scanMethod === 'camera'
              ? <Camera className="w-3 h-3" />
              : <Upload className="w-3 h-3" />;

            return (
              <div key={scan._id} className="card p-4 flex items-start gap-4">
                <div className={`w-9 h-9 rounded-xl ${cfg.bg} flex items-center justify-center shrink-0`}>
                  <Icon className={`w-4.5 h-4.5 ${cfg.color}`} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 text-sm truncate">
                        {med
                          ? med.name
                          : scan.gs1Data?.batchNumber
                          ? `Batch: ${scan.gs1Data.batchNumber}`
                          : scan.rawData.substring(0, 40) + (scan.rawData.length > 40 ? '…' : '')}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                        <span className="flex items-center gap-1 text-xs text-slate-400">
                          {methodIcon}
                          {scan.scanMethod}
                        </span>
                        <span className="flex items-center gap-1 text-xs text-slate-400">
                          <QrCode className="w-3 h-3" />
                          {scan.symbology}
                        </span>
                        <span className="text-xs text-slate-400">
                          {new Date(scan.scannedAt).toLocaleString('en-IN', {
                            day: 'numeric', month: 'short',
                            hour: '2-digit', minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-medium ${cfg.color}`}>{cfg.label}</span>
                      {med && (
                        <Link to={`/medicines/${med._id}`} className="text-slate-300 hover:text-brand-500 transition-colors">
                          <ChevronRight className="w-4 h-4" />
                        </Link>
                      )}
                    </div>
                  </div>

                  {scan.gs1Data && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {scan.gs1Data.gtin && (
                        <span className="text-xs bg-slate-50 text-slate-500 px-2 py-0.5 rounded font-mono">
                          GTIN: {scan.gs1Data.gtin}
                        </span>
                      )}
                      {scan.gs1Data.batchNumber && (
                        <span className="text-xs bg-slate-50 text-slate-500 px-2 py-0.5 rounded font-mono">
                          Batch: {scan.gs1Data.batchNumber}
                        </span>
                      )}
                      {scan.gs1Data.expiryDate && (
                        <span className="text-xs bg-slate-50 text-slate-500 px-2 py-0.5 rounded font-mono">
                          Exp: {scan.gs1Data.expiryDate}
                        </span>
                      )}
                    </div>
                  )}

                  {scan.errorMessage && (
                    <p className="mt-1.5 text-xs text-danger-500">{scan.errorMessage}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="btn-secondary btn-sm disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-sm text-slate-500">Page {page} of {totalPages}</span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="btn-secondary btn-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
