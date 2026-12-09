export interface Medicine {
  _id: string;
  name: string;
  genericName: string;
  composition: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  manufacturerAddress?: string;
  gtin: string;
  batchNumber: string;
  serialNumber?: string;
  manufacturingDate: string;
  expiryDate: string;
  storageConditions?: string;
  indications?: string;
  contraindications?: string;
  sideEffects?: string;
  activeIngredients?: string[];
  schedule?: string;
  rxRequired?: boolean;
  isTestData: boolean;
  expiryStatus: 'valid' | 'expiring_soon' | 'expired';
  daysUntilExpiry: number;
  createdAt: string;
  updatedAt: string;
}

export interface GS1Data {
  gtin?: string;
  batchNumber?: string;
  expiryDate?: string;
  serialNumber?: string;
}

export interface ScanRecord {
  _id: string;
  scanMethod: 'camera' | 'upload';
  symbology: 'QR_CODE' | 'DATA_MATRIX' | 'UNKNOWN';
  rawData: string;
  gs1Data?: GS1Data;
  medicineId?: Medicine | string;
  status: 'success' | 'not_found' | 'invalid_code' | 'parse_error' | 'error';
  errorMessage?: string;
  scannedAt: string;
}

export interface ScanResult {
  success: boolean;
  medicine?: Medicine;
  gs1Data?: GS1Data;
  scanId?: string;
  error?: string;
  error_type?: 'GLARE_DETECTED' | 'SEVERE_DISTORTION' | 'BARCODE_STRUCTURE_MISSING' | 'LOCALISATION_FAILED' | 'UNREADABLE';
  details?: string[];
  rawData?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export type ScanMode = 'camera' | 'upload';
