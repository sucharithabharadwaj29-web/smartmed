import { Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { parseGS1 } from '../services/gs1Parser';
import { lookupMedicine } from '../services/medicineService';
import { recordScan, getScanHistory, getScanById, clearScanHistory } from '../services/scanHistoryService';
import { ScanMethod, ScanSymbology } from '../models/ScanHistory';
import { logger } from '../utils/logger';

function qs(val: unknown): string | undefined {
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0] as string;
  return undefined;
}

const decodeSchema = Joi.object({
  rawData: Joi.string().min(1).max(2000).required(),
  symbology: Joi.string().valid('QR_CODE', 'DATA_MATRIX', 'UNKNOWN').default('UNKNOWN'),
  scanMethod: Joi.string().valid('camera', 'upload').default('camera'),
  sessionId: Joi.string().max(100).optional(),
});

export async function decode(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = decodeSchema.validate(req.body);
    if (error) {
      res.status(400).json({ success: false, error: error.details[0].message });
      return;
    }

    const { rawData, symbology, scanMethod, sessionId } = value as {
      rawData: string;
      symbology: ScanSymbology;
      scanMethod: ScanMethod;
      sessionId?: string;
    };

    // Parse GS1 data from the raw barcode content
    const gs1 = parseGS1(rawData);

    if (!gs1.isValid) {
      await recordScan({
        sessionId,
        scanMethod,
        symbology,
        rawData,
        status: 'parse_error',
        errorMessage: gs1.errors.join('; '),
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.status(422).json({
        success: false,
        error: 'Could not extract valid GS1 identifiers from barcode',
        details: gs1.errors,
        rawData,
      });
      return;
    }

    // Look up medicine in database
    const lookupResult = await lookupMedicine({
      gtin: gs1.gtin,
      batchNumber: gs1.batchNumber,
    });

    const scanStatus = lookupResult.found ? 'success' : 'not_found';

    // Record the scan
    const scanRecord = await recordScan({
      sessionId,
      scanMethod,
      symbology,
      rawData,
      gs1Data: {
        gtin: gs1.gtin,
        batchNumber: gs1.batchNumber,
        expiryDate: gs1.expiryDate,
        serialNumber: gs1.serialNumber,
        raw: rawData,
      },
      medicineId: lookupResult.medicine?._id?.toString(),
      status: scanStatus,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    if (!lookupResult.found) {
      res.status(404).json({
        success: false,
        error: 'No medicine record found for the scanned identifiers',
        gs1Data: {
          gtin: gs1.gtin,
          batchNumber: gs1.batchNumber,
          expiryDate: gs1.expiryDate,
          serialNumber: gs1.serialNumber,
        },
        scanId: scanRecord._id,
      });
      return;
    }

    res.status(200).json({
      success: true,
      medicine: lookupResult.medicine,
      gs1Data: {
        gtin: gs1.gtin,
        batchNumber: gs1.batchNumber,
        expiryDate: gs1.expiryDate,
        serialNumber: gs1.serialNumber,
      },
      scanId: scanRecord._id,
    });
  } catch (err) {
    next(err);
  }
}

export async function history(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(1, parseInt(String(qs(req.query.page) ?? '1')));
    const limit = Math.min(50, Math.max(1, parseInt(String(qs(req.query.limit) ?? '15'))));
    const sessionId = qs(req.query.sessionId);

    const result = await getScanHistory(page, limit, sessionId);
    res.status(200).json({ success: true, ...result, page, limit });
  } catch (err) {
    next(err);
  }
}

export async function getScan(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = String(req.params['id'] ?? '');
    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      res.status(400).json({ success: false, error: 'Invalid scan ID' });
      return;
    }

    const scan = await getScanById(id);
    if (!scan) {
      res.status(404).json({ success: false, error: 'Scan record not found' });
      return;
    }

    res.status(200).json({ success: true, scan });
  } catch (err) {
    next(err);
  }
}

export async function clearHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessionId = qs(req.query.sessionId);
    const deleted = await clearScanHistory(sessionId);
    res.status(200).json({ success: true, deleted, message: `${deleted} scan records cleared` });
  } catch (err) {
    next(err);
  }
}
