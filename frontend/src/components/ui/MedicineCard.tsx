import { Link } from 'react-router-dom';
import { Building2, Calendar, Hash, ChevronRight, FlaskConical } from 'lucide-react';
import type { Medicine } from '../../types';
import { ExpiryBadge } from './ExpiryBadge';

interface MedicineCardProps {
  medicine: Medicine;
  compact?: boolean;
}

export function MedicineCard({ medicine, compact }: MedicineCardProps) {
  if (compact) {
    return (
      <Link
        to={`/medicines/${medicine._id}`}
        className="card-hover p-4 flex items-center justify-between gap-3 group"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-brand-50 flex items-center justify-center shrink-0">
            <FlaskConical className="w-5 h-5 text-brand-600" />
          </div>
          <div className="min-w-0">
            <p className="font-medium text-slate-800 text-sm truncate">{medicine.name}</p>
            <p className="text-xs text-slate-500 truncate">{medicine.genericName}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ExpiryBadge medicine={medicine} size="sm" />
          <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-400 transition-colors" />
        </div>
      </Link>
    );
  }

  return (
    <Link to={`/medicines/${medicine._id}`} className="card-hover block p-5 group">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-brand-50 to-teal-50 flex items-center justify-center shrink-0">
            <FlaskConical className="w-5.5 h-5.5 text-brand-600" />
          </div>
          <div>
            <h3 className="font-display font-semibold text-slate-900 leading-tight group-hover:text-brand-700 transition-colors">
              {medicine.name}
            </h3>
            <p className="text-sm text-slate-500 mt-0.5">{medicine.genericName}</p>
          </div>
        </div>
        <ExpiryBadge medicine={medicine} />
      </div>

      <div className="space-y-2 mb-4">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Building2 className="w-3.5 h-3.5" />
          <span className="truncate">{medicine.manufacturer}</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Hash className="w-3.5 h-3.5" />
          <span className="font-mono">Batch: {medicine.batchNumber}</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Calendar className="w-3.5 h-3.5" />
          <span>
            Expires:{' '}
            {new Date(medicine.expiryDate).toLocaleDateString('en-IN', {
              day: 'numeric', month: 'short', year: 'numeric',
            })}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <span className="badge-blue">{medicine.dosageForm}</span>
          <span className="badge-slate">{medicine.strength}</span>
        </div>
        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-500 transition-colors" />
      </div>
    </Link>
  );
}
