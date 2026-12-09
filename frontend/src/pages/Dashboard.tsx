import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Scan, Pill, Clock, TrendingUp, AlertTriangle, CheckCircle,
  XCircle, ChevronRight, Activity, Wifi, WifiOff
} from 'lucide-react';
import { listMedicines, getScanHistory, checkHealth } from '../services/api';
import type { Medicine, ScanRecord } from '../types';
import { ExpiryBadge } from '../components/ui/ExpiryBadge';
import { PageLoading } from '../components/ui/LoadingSpinner';
import { TestDataBanner } from '../components/ui/ErrorAlert';

interface DashboardStats {
  total: number;
  valid: number;
  expiringSoon: number;
  expired: number;
}

export function Dashboard() {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [recentScans, setRecentScans] = useState<ScanRecord[]>([]);
  const [stats, setStats] = useState<DashboardStats>({ total: 0, valid: 0, expiringSoon: 0, expired: 0 });
  const [dbStatus, setDbStatus] = useState<'unknown' | 'connected' | 'error'>('unknown');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [healthData, medData, scanData] = await Promise.allSettled([
          checkHealth(),
          listMedicines(1, 50),
          getScanHistory(1, 5),
        ]);

        if (healthData.status === 'fulfilled') {
          setDbStatus(healthData.value.database.status === 'connected' ? 'connected' : 'error');
        } else {
          setDbStatus('error');
        }

        if (medData.status === 'fulfilled') {
          const meds = medData.value.medicines;
          setMedicines(meds.slice(0, 6));
          setStats({
            total: medData.value.total,
            valid: meds.filter((m) => m.expiryStatus === 'valid').length,
            expiringSoon: meds.filter((m) => m.expiryStatus === 'expiring_soon').length,
            expired: meds.filter((m) => m.expiryStatus === 'expired').length,
          });
        }

        if (scanData.status === 'fulfilled') {
          setRecentScans(scanData.value.scans);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) return <PageLoading />;

  const statCards = [
    {
      icon: Pill,
      label: 'Total Medicines',
      value: stats.total,
      color: 'brand',
      bg: 'bg-brand-50',
      iconColor: 'text-brand-600',
    },
    {
      icon: CheckCircle,
      label: 'Valid',
      value: stats.valid,
      color: 'success',
      bg: 'bg-success-50',
      iconColor: 'text-success-600',
    },
    {
      icon: AlertTriangle,
      label: 'Expiring Soon',
      value: stats.expiringSoon,
      color: 'warning',
      bg: 'bg-warning-50',
      iconColor: 'text-warning-600',
    },
    {
      icon: XCircle,
      label: 'Expired',
      value: stats.expired,
      color: 'danger',
      bg: 'bg-danger-50',
      iconColor: 'text-danger-600',
    },
  ];

  return (
    <div className="page-container">
      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="text-slate-500 mt-1">SmartMed medicine identification overview</p>
        </div>
        <div className="flex items-center gap-2">
          <div className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full
            ${dbStatus === 'connected' ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700'}`}>
            {dbStatus === 'connected'
              ? <Wifi className="w-3.5 h-3.5" />
              : <WifiOff className="w-3.5 h-3.5" />
            }
            {dbStatus === 'connected' ? 'DB Connected' : 'DB Offline'}
          </div>
        </div>
      </div>

      <TestDataBanner />

      {error && (
        <div className="mt-4 rounded-xl bg-danger-50 border border-danger-200 p-4 text-sm text-danger-700">
          {error}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
        {statCards.map(({ icon: Icon, label, value, bg, iconColor }) => (
          <div key={label} className="stat-card">
            <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center shrink-0`}>
              <Icon className={`w-5 h-5 ${iconColor}`} />
            </div>
            <div>
              <p className="text-2xl font-display font-bold text-slate-900">{value}</p>
              <p className="text-xs text-slate-500 mt-0.5">{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <div className="grid sm:grid-cols-3 gap-4 mt-6">
        <Link
          to="/scanner"
          className="card-hover p-5 group flex items-center gap-4 bg-gradient-to-br from-brand-600 to-brand-700 text-white rounded-2xl"
        >
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center">
            <Scan className="w-6 h-6" />
          </div>
          <div>
            <p className="font-semibold">Scan Medicine</p>
            <p className="text-xs text-white/70 mt-0.5">QR · DataMatrix · Upload</p>
          </div>
          <ChevronRight className="w-5 h-5 ml-auto opacity-70 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
        </Link>

        <Link to="/medicines" className="card-hover p-5 group flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-teal-50 flex items-center justify-center">
            <Pill className="w-6 h-6 text-teal-600" />
          </div>
          <div>
            <p className="font-semibold text-slate-900">Browse Medicines</p>
            <p className="text-xs text-slate-500 mt-0.5">{stats.total} records</p>
          </div>
          <ChevronRight className="w-5 h-5 ml-auto text-slate-300 group-hover:text-slate-400 group-hover:translate-x-1 transition-all" />
        </Link>

        <Link to="/history" className="card-hover p-5 group flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center">
            <Clock className="w-6 h-6 text-slate-600" />
          </div>
          <div>
            <p className="font-semibold text-slate-900">Scan History</p>
            <p className="text-xs text-slate-500 mt-0.5">Recent scans</p>
          </div>
          <ChevronRight className="w-5 h-5 ml-auto text-slate-300 group-hover:text-slate-400 group-hover:translate-x-1 transition-all" />
        </Link>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mt-8">
        {/* Recent medicines */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="section-title">Medicine Records</h2>
            <Link to="/medicines" className="text-xs text-brand-600 hover:text-brand-700 font-medium flex items-center gap-1">
              View all <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="space-y-2">
            {medicines.length === 0 ? (
              <div className="card p-8 text-center text-slate-400 text-sm">
                No medicines found. Run the seed script to add test data.
              </div>
            ) : (
              medicines.map((med) => (
                <Link
                  key={med._id}
                  to={`/medicines/${med._id}`}
                  className="card-hover flex items-center justify-between p-4 group"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 text-sm truncate">{med.name}</p>
                    <p className="text-xs text-slate-500 truncate">{med.manufacturer}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    <ExpiryBadge medicine={med} size="sm" />
                    <ChevronRight className="w-4 h-4 text-slate-300" />
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Recent scans */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="section-title">Recent Scans</h2>
            <Link to="/history" className="text-xs text-brand-600 hover:text-brand-700 font-medium flex items-center gap-1">
              View all <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="space-y-2">
            {recentScans.length === 0 ? (
              <div className="card p-8 text-center">
                <TrendingUp className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                <p className="text-sm text-slate-400">No scans yet. Use the scanner to get started.</p>
              </div>
            ) : (
              recentScans.map((scan) => {
                const med = typeof scan.medicineId === 'object' ? scan.medicineId as Medicine : null;
                return (
                  <div key={scan._id} className="card p-4 flex items-start gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0
                      ${scan.status === 'success' ? 'bg-success-50' : 'bg-danger-50'}`}>
                      {scan.status === 'success'
                        ? <CheckCircle className="w-4 h-4 text-success-600" />
                        : <XCircle className="w-4 h-4 text-danger-500" />
                      }
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-800 truncate">
                        {med ? med.name : scan.gs1Data?.batchNumber || scan.rawData.substring(0, 30)}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-slate-400">
                          {new Date(scan.scannedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-xs text-slate-300">·</span>
                        <span className="text-xs text-slate-400">{scan.symbology}</span>
                      </div>
                    </div>
                    <span className={`text-xs font-medium shrink-0 ${scan.status === 'success' ? 'text-success-600' : 'text-danger-500'}`}>
                      {scan.status === 'success' ? 'Found' : 'Failed'}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* API status */}
      <div className="mt-8 card p-4">
        <div className="flex items-center gap-2 mb-3">
          <Activity className="w-4 h-4 text-brand-600" />
          <span className="text-sm font-medium text-slate-700">API Endpoints</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
          {[
            'GET /api/health',
            'GET /api/medicines',
            'POST /api/medicines/lookup',
            'POST /api/scan/decode',
          ].map((ep) => (
            <span key={ep} className="bg-slate-50 rounded-lg px-3 py-2 text-slate-600 border border-slate-100">
              {ep}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
