import mongoose, { Document, Schema } from 'mongoose';

export type ScanMethod = 'camera' | 'upload';
export type ScanSymbology = 'QR_CODE' | 'DATA_MATRIX' | 'UNKNOWN';
export type ScanStatus = 'success' | 'not_found' | 'invalid_code' | 'parse_error' | 'error';

export interface IGS1Data {
  gtin?: string;
  batchNumber?: string;
  expiryDate?: string;
  serialNumber?: string;
  raw: string;
}

export interface IScanHistory extends Document {
  sessionId?: string;
  scanMethod: ScanMethod;
  symbology: ScanSymbology;
  rawData: string;
  gs1Data?: IGS1Data;
  medicineId?: mongoose.Types.ObjectId;
  status: ScanStatus;
  errorMessage?: string;
  ipAddress?: string;
  userAgent?: string;
  scannedAt: Date;
}

const GS1DataSchema = new Schema(
  {
    gtin: String,
    batchNumber: String,
    expiryDate: String,
    serialNumber: String,
    raw: { type: String, required: true },
  },
  { _id: false }
);

const ScanHistorySchema = new Schema(
  {
    sessionId: { type: String, index: true },
    scanMethod: {
      type: String,
      enum: ['camera', 'upload'],
      required: true,
    },
    symbology: {
      type: String,
      enum: ['QR_CODE', 'DATA_MATRIX', 'UNKNOWN'],
      required: true,
    },
    rawData: { type: String, required: true },
    gs1Data: GS1DataSchema,
    medicineId: {
      type: Schema.Types.ObjectId,
      ref: 'Medicine',
    },
    status: {
      type: String,
      enum: ['success', 'not_found', 'invalid_code', 'parse_error', 'error'],
      required: true,
    },
    errorMessage: String,
    ipAddress: String,
    userAgent: String,
    scannedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: false,
  }
);

ScanHistorySchema.index({ scannedAt: -1 });

export const ScanHistory = mongoose.model('ScanHistory', ScanHistorySchema);
