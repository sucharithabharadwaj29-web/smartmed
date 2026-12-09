import { ScanHistory, IScanHistory, ScanMethod, ScanSymbology, ScanStatus, IGS1Data } from '../models/ScanHistory';
import mongoose from 'mongoose';
import { logger } from '../utils/logger';

export interface CreateScanRecordParams {
  sessionId?: string;
  scanMethod: ScanMethod;
  symbology: ScanSymbology;
  rawData: string;
  gs1Data?: IGS1Data;
  medicineId?: string;
  status: ScanStatus;
  errorMessage?: string;
  ipAddress?: string;
  userAgent?: string;
}

export async function recordScan(params: CreateScanRecordParams): Promise<IScanHistory> {
  try {
    const scan = new ScanHistory({
      ...params,
      medicineId: params.medicineId ? new mongoose.Types.ObjectId(params.medicineId) : undefined,
      scannedAt: new Date(),
    });
    await scan.save();
    logger.debug(`Scan recorded: ${scan._id} (${params.status})`);
    return scan as unknown as IScanHistory;
  } catch (error) {
    logger.error('Failed to record scan:', error);
    throw error;
  }
}

export async function getScanHistory(
  page = 1,
  limit = 20,
  sessionId?: string
): Promise<{ scans: unknown[]; total: number; pages: number }> {
  const query = sessionId ? { sessionId } : {};

  const [scans, total] = await Promise.all([
    ScanHistory.find(query)
      .populate('medicineId', 'name genericName gtin batchNumber expiryDate')
      .sort({ scannedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ScanHistory.countDocuments(query),
  ]);

  return { scans, total, pages: Math.ceil(total / limit) };
}

export async function getScanById(id: string): Promise<unknown> {
  return ScanHistory.findById(id)
    .populate('medicineId')
    .lean();
}

export async function clearScanHistory(sessionId?: string): Promise<number> {
  const query = sessionId ? { sessionId } : {};
  const result = await ScanHistory.deleteMany(query);
  return result.deletedCount;
}
