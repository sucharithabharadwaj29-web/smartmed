/**
 * Utility functions to compute medicine expiry status.
 * Used when returning lean (plain object) medicine records from MongoDB.
 */

export type ExpiryStatus = 'valid' | 'expiring_soon' | 'expired';

export function computeExpiryStatus(expiryDate: Date | string): ExpiryStatus {
  const expiry = new Date(expiryDate);
  const now = new Date();
  const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  if (expiry < now) return 'expired';
  if (expiry < thirtyDaysFromNow) return 'expiring_soon';
  return 'valid';
}

export function computeDaysUntilExpiry(expiryDate: Date | string): number {
  const expiry = new Date(expiryDate);
  const now = new Date();
  const diff = expiry.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function enrichMedicine(medicine: any): any {
  if (!medicine || !medicine.expiryDate) return medicine;
  return {
    ...medicine,
    expiryStatus: computeExpiryStatus(medicine.expiryDate),
    daysUntilExpiry: computeDaysUntilExpiry(medicine.expiryDate),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function enrichMedicines(medicines: any[]): any[] {
  return medicines.map(enrichMedicine);
}
