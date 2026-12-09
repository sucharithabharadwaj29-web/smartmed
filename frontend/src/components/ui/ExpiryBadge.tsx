import { AlertTriangle, CheckCircle, XCircle } from 'lucide-react';
import type { Medicine } from '../../types';

interface ExpiryBadgeProps {
  medicine: Medicine;
  size?: 'sm' | 'md' | 'lg';
}

export function ExpiryBadge({ medicine, size = 'md' }: ExpiryBadgeProps) {
  const { expiryStatus, daysUntilExpiry } = medicine;

  const configs = {
    valid: {
      class: 'badge-green',
      icon: CheckCircle,
      label: daysUntilExpiry > 365
        ? 'Valid'
        : `Valid (${daysUntilExpiry}d)`,
    },
    expiring_soon: {
      class: 'badge-yellow',
      icon: AlertTriangle,
      label: `Expires in ${daysUntilExpiry}d`,
    },
    expired: {
      class: 'badge-red',
      icon: XCircle,
      label: `Expired ${Math.abs(daysUntilExpiry)}d ago`,
    },
  };

  const config = configs[expiryStatus];
  const Icon = config.icon;

  const sizeClass = {
    sm: 'text-xs px-2 py-0.5',
    md: 'text-xs px-2.5 py-1',
    lg: 'text-sm px-3 py-1.5',
  }[size];

  return (
    <span className={`${config.class} ${sizeClass} inline-flex items-center gap-1`}>
      <Icon className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {config.label}
    </span>
  );
}

export function ExpiryStatusBar({ medicine }: { medicine: Medicine }) {
  const { expiryStatus } = medicine;
  const expiryDate = new Date(medicine.expiryDate);
  const mfgDate = new Date(medicine.manufacturingDate);
  const now = new Date();

  const totalLife = expiryDate.getTime() - mfgDate.getTime();
  const elapsed = now.getTime() - mfgDate.getTime();
  const pct = Math.min(100, Math.max(0, (elapsed / totalLife) * 100));

  const barColor = {
    valid: 'bg-success-500',
    expiring_soon: 'bg-warning-500',
    expired: 'bg-danger-500',
  }[expiryStatus];

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-slate-500">
        <span>Mfg: {new Date(medicine.manufacturingDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span>
        <span>Exp: {expiryDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span>
      </div>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-xs text-slate-500 text-center">
        {pct.toFixed(0)}% of shelf life elapsed
      </p>
    </div>
  );
}

export function LargeExpiryCard({ medicine }: { medicine: Medicine }) {
  const { expiryStatus } = medicine;

  const configs = {
    valid: {
      bg: 'bg-success-50',
      border: 'border-success-200',
      text: 'text-success-700',
      icon: CheckCircle,
      heading: 'Valid Medicine',
    },
    expiring_soon: {
      bg: 'bg-warning-50',
      border: 'border-warning-200',
      text: 'text-warning-700',
      icon: AlertTriangle,
      heading: 'Expiring Soon',
    },
    expired: {
      bg: 'bg-danger-50',
      border: 'border-danger-200',
      text: 'text-danger-700',
      icon: XCircle,
      heading: 'Medicine Expired',
    },
  };

  const c = configs[expiryStatus];
  const Icon = c.icon;

  return (
    <div className={`rounded-2xl border-2 ${c.bg} ${c.border} p-5`}>
      <div className="flex items-center gap-3 mb-3">
        <Icon className={`w-6 h-6 ${c.text}`} />
        <h3 className={`font-display font-bold text-lg ${c.text}`}>{c.heading}</h3>
      </div>
      <ExpiryStatusBar medicine={medicine} />
      {expiryStatus === 'expired' && (
        <p className="mt-3 text-sm text-danger-700 font-medium">
          ⚠ Do not use this medicine. It has passed its expiry date.
        </p>
      )}
      {expiryStatus === 'expiring_soon' && (
        <p className="mt-3 text-sm text-warning-700">
          This medicine expires soon. Verify with a pharmacist before use.
        </p>
      )}
    </div>
  );
}
