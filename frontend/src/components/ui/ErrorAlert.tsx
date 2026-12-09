import { AlertCircle, X } from 'lucide-react';

interface ErrorAlertProps {
  message: string;
  details?: string[];
  onDismiss?: () => void;
}

export function ErrorAlert({ message, details, onDismiss }: ErrorAlertProps) {
  return (
    <div className="rounded-xl border border-danger-200 bg-danger-50 p-4 animate-slide-up">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-danger-600 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-danger-800">{message}</p>
          {details && details.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {details.map((d, i) => (
                <li key={i} className="text-xs text-danger-600">• {d}</li>
              ))}
            </ul>
          )}
        </div>
        {onDismiss && (
          <button
            onClick={onDismiss}
            className="shrink-0 text-danger-500 hover:text-danger-700 transition-colors"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

export function InfoBanner({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
      <p className="text-sm text-brand-700">{message}</p>
    </div>
  );
}

export function TestDataBanner() {
  return (
    <div className="rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 flex items-center gap-2.5">
      <span className="text-warning-500 text-base">⚠</span>
      <p className="text-xs text-warning-700 font-medium">
        All medicine data shown is <strong>synthetic test data</strong> for development purposes only — not real pharmaceutical records.
      </p>
    </div>
  );
}
