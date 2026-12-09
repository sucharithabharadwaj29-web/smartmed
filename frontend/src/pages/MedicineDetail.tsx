import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Building2, Calendar, Hash, FlaskConical,
  Thermometer, AlertTriangle, CheckCircle2, Info, ShieldAlert, Package
} from 'lucide-react';
import { getMedicineById } from '../services/api';
import type { Medicine } from '../types';
import { ExpiryBadge, LargeExpiryCard } from '../components/ui/ExpiryBadge';
import { PageLoading } from '../components/ui/LoadingSpinner';
import { TestDataBanner } from '../components/ui/ErrorAlert';

export function MedicineDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getMedicineById(id)
      .then(setMedicine)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load medicine'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <PageLoading />;

  if (error || !medicine) {
    return (
      <div className="page-container max-w-3xl">
        <button onClick={() => navigate(-1)} className="btn-ghost mb-6">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div className="card p-10 text-center">
          <AlertTriangle className="w-12 h-12 text-warning-400 mx-auto mb-4" />
          <h2 className="font-display font-bold text-xl text-slate-700 mb-2">Medicine not found</h2>
          <p className="text-slate-500 text-sm mb-6">{error || 'The requested medicine record does not exist.'}</p>
          <Link to="/medicines" className="btn-primary">Browse Medicines</Link>
        </div>
      </div>
    );
  }

  const expiryDate = new Date(medicine.expiryDate);
  const mfgDate = new Date(medicine.manufacturingDate);

  return (
    <div className="page-container max-w-3xl">
      {/* Back */}
      <button onClick={() => navigate(-1)} className="btn-ghost mb-6">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      <TestDataBanner />

      {/* Hero card */}
      <div className="card mt-5 overflow-hidden">
        <div className="bg-gradient-to-br from-brand-600 to-teal-600 p-6 text-white">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center">
                <FlaskConical className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="font-display text-2xl font-bold leading-tight">{medicine.name}</h1>
                <p className="text-white/70 mt-1">{medicine.genericName}</p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <span className="bg-white/20 text-white text-xs px-2.5 py-1 rounded-full">
                    {medicine.dosageForm}
                  </span>
                  <span className="bg-white/20 text-white text-xs px-2.5 py-1 rounded-full">
                    {medicine.strength}
                  </span>
                  {medicine.rxRequired && (
                    <span className="bg-white/20 text-white text-xs px-2.5 py-1 rounded-full flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" /> Rx Required
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="shrink-0">
              <ExpiryBadge medicine={medicine} size="lg" />
            </div>
          </div>
        </div>
      </div>

      {/* Expiry status */}
      <div className="mt-5">
        <LargeExpiryCard medicine={medicine} />
      </div>

      <div className="grid md:grid-cols-2 gap-5 mt-5">
        {/* Identification */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Hash className="w-4 h-4 text-brand-500" />
            <h2 className="font-display font-semibold text-slate-900">Identification</h2>
          </div>
          <div className="space-y-0">
            <InfoRow label="GTIN" value={<code className="font-mono text-xs bg-slate-50 px-2 py-0.5 rounded">{medicine.gtin}</code>} />
            <InfoRow label="Batch / Lot" value={<code className="font-mono text-xs">{medicine.batchNumber}</code>} />
            {medicine.serialNumber && <InfoRow label="Serial No." value={medicine.serialNumber} />}
            {medicine.schedule && (
              <InfoRow label="Schedule" value={
                <span className="badge-blue">{medicine.schedule}</span>
              } />
            )}
          </div>
        </div>

        {/* Dates */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Calendar className="w-4 h-4 text-teal-500" />
            <h2 className="font-display font-semibold text-slate-900">Dates</h2>
          </div>
          <div className="space-y-0">
            <InfoRow
              label="Manufactured"
              value={mfgDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
            />
            <InfoRow
              label="Expires"
              value={
                <span className={medicine.expiryStatus === 'expired' ? 'text-danger-600 font-semibold' : ''}>
                  {expiryDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                </span>
              }
            />
            <InfoRow
              label="Days Remaining"
              value={
                medicine.daysUntilExpiry > 0
                  ? `${medicine.daysUntilExpiry} days`
                  : `Expired ${Math.abs(medicine.daysUntilExpiry)} days ago`
              }
            />
          </div>
        </div>

        {/* Manufacturer */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Building2 className="w-4 h-4 text-slate-500" />
            <h2 className="font-display font-semibold text-slate-900">Manufacturer</h2>
          </div>
          <div className="space-y-0">
            <InfoRow label="Name" value={medicine.manufacturer} />
            {medicine.manufacturerAddress && (
              <InfoRow label="Address" value={medicine.manufacturerAddress} />
            )}
          </div>
        </div>

        {/* Composition */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <FlaskConical className="w-4 h-4 text-teal-500" />
            <h2 className="font-display font-semibold text-slate-900">Composition</h2>
          </div>
          <p className="text-sm text-slate-700">{medicine.composition}</p>
          {medicine.activeIngredients && medicine.activeIngredients.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {medicine.activeIngredients.map((ing) => (
                <span key={ing} className="badge-blue">{ing}</span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Clinical info */}
      {(medicine.indications || medicine.contraindications || medicine.sideEffects || medicine.storageConditions) && (
        <div className="card p-5 mt-5 space-y-5">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-brand-500" />
            <h2 className="font-display font-semibold text-slate-900">Clinical Information</h2>
          </div>
          {medicine.indications && (
            <ClinicalSection icon={CheckCircle2} color="success" title="Indications" text={medicine.indications} />
          )}
          {medicine.contraindications && (
            <ClinicalSection icon={AlertTriangle} color="danger" title="Contraindications" text={medicine.contraindications} />
          )}
          {medicine.sideEffects && (
            <ClinicalSection icon={AlertTriangle} color="warning" title="Side Effects" text={medicine.sideEffects} />
          )}
          {medicine.storageConditions && (
            <ClinicalSection icon={Thermometer} color="brand" title="Storage" text={medicine.storageConditions} />
          )}
        </div>
      )}

      {medicine.isTestData && (
        <div className="mt-5 rounded-xl bg-warning-50 border border-warning-200 p-4 flex items-start gap-3">
          <Package className="w-5 h-5 text-warning-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-warning-800">Synthetic Test Record</p>
            <p className="text-xs text-warning-600 mt-0.5">
              This record is synthetic test data created for development purposes only.
              It is not a real pharmaceutical record and should not be used for clinical decisions.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="info-row">
      <span className="info-label">{label}</span>
      <span className="info-value">{value}</span>
    </div>
  );
}

function ClinicalSection({
  icon: Icon, color, title, text
}: { icon: React.ElementType; color: string; title: string; text: string }) {
  return (
    <div className={`rounded-xl bg-${color}-50 border border-${color}-100 p-4`}>
      <div className={`flex items-center gap-2 mb-2 text-${color}-700`}>
        <Icon className="w-4 h-4" />
        <span className="font-medium text-sm">{title}</span>
      </div>
      <p className="text-sm text-slate-700">{text}</p>
    </div>
  );
}
