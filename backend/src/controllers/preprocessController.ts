import { Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { preprocessAndDecode, checkPreprocessHealth, preprocessMultiframe } from '../services/preprocessService';
import { parseGS1 } from '../services/gs1Parser';
import { lookupMedicine } from '../services/medicineService';
import { recordScan } from '../services/scanHistoryService';
import { ScanMethod, ScanSymbology } from '../models/ScanHistory';
import { logger } from '../utils/logger';

function qs(val: unknown): string | undefined {
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0] as string;
  return undefined;
}

const preprocessSchema = Joi.object({
  image:      Joi.string().min(100).max(12_000_000).required(),   // base64
  scanMethod: Joi.string().valid('camera', 'upload').default('upload'),
  sessionId:  Joi.string().max(100).optional(),
});

/**
 * POST /api/scan/preprocess
 *
 * Accepts a base64-encoded image. Forwards it to the Python preprocessing
 * service which runs OpenCV variants + zxingcpp. If the service decodes the
 * barcode, the result is passed through the existing GS1 parser and
 * medicine lookup — identical to the standard /api/scan/decode flow.
 *
 * Returns the same response shape as /api/scan/decode, with an extra
 * `preprocessing` field that exposes the pipeline log for transparency.
 */
export async function preprocessScan(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = preprocessSchema.validate(req.body);
    if (error) {
      res.status(400).json({ success: false, error: error.details[0].message });
      return;
    }

    const { image, scanMethod, sessionId } = value as {
      image: string;
      scanMethod: ScanMethod;
      sessionId?: string;
    };

    // --- Step 1: forward to Python preprocessing service ---
    const ppResult = await preprocessAndDecode(image);

    if (ppResult.service_unavailable) {
      res.status(503).json({
        success: false,
        error: 'Enhanced scanning service is not running. Start the preprocessing service to use this feature.',
        service_unavailable: true,
      });
      return;
    }

    if (!ppResult.success || !ppResult.text) {
      await recordScan({
        sessionId,
        scanMethod,
        symbology: 'DATA_MATRIX' as ScanSymbology,
        rawData: ppResult.text || '[preprocessing_failed]',
        status: 'parse_error',
        errorMessage: ppResult.error || 'Preprocessing failed to decode barcode',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.status(422).json({
        success: false,
        error: ppResult.error || 'Barcode too damaged to recover',
        error_type: ppResult.error_type,          // Part A classification
        preprocessing: {
          variants_tried: ppResult.variants_tried ?? 0,
          pipeline_log:   ppResult.pipeline_log   ?? [],
          total_ms:       ppResult.total_ms        ?? 0,
        },
      });
      return;
    }

    const rawData      = ppResult.text;
    const winningSt    = ppResult.winning_stage ?? 'unknown';
    const formatStr    = ppResult.format ?? 'UNKNOWN';
    const symbology: ScanSymbology =
      formatStr.toLowerCase().includes('qr')          ? 'QR_CODE'
      : formatStr.toLowerCase().includes('data matrix') ? 'DATA_MATRIX'
      : 'UNKNOWN';

    logger.info('Preprocess decoded via stage "%s" in %dms: %s…',
      winningSt, ppResult.total_ms, rawData.substring(0, 40));

    // --- Step 2: GS1 parse (same as /api/scan/decode) ---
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
        error: 'Barcode decoded but GS1 identifiers could not be parsed',
        details: gs1.errors,
        rawData,
        preprocessing: {
          winning_stage: winningSt,
          variants_tried: ppResult.variants_tried ?? 0,
          total_ms:       ppResult.total_ms        ?? 0,
        },
      });
      return;
    }

    // --- Step 3: medicine lookup (same as /api/scan/decode) ---
    const lookupResult = await lookupMedicine({
      gtin:        gs1.gtin,
      batchNumber: gs1.batchNumber,
    });

    const scanStatus = lookupResult.found ? 'success' : 'not_found';

    const scanRecord = await recordScan({
      sessionId,
      scanMethod,
      symbology,
      rawData,
      gs1Data: {
        gtin:        gs1.gtin,
        batchNumber: gs1.batchNumber,
        expiryDate:  gs1.expiryDate,
        serialNumber: gs1.serialNumber,
        raw: rawData,
      },
      medicineId: lookupResult.medicine?._id?.toString(),
      status: scanStatus,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    const preprocessingMeta = {
      winning_stage:  winningSt,
      variants_tried: ppResult.variants_tried ?? 0,
      total_ms:       ppResult.total_ms        ?? 0,
      pipeline_log:   ppResult.pipeline_log    ?? [],
    };

    if (!lookupResult.found) {
      res.status(404).json({
        success: false,
        error: 'No medicine record found for the scanned identifiers',
        gs1Data: { gtin: gs1.gtin, batchNumber: gs1.batchNumber, expiryDate: gs1.expiryDate, serialNumber: gs1.serialNumber },
        scanId: scanRecord._id,
        preprocessing: preprocessingMeta,
      });
      return;
    }

    res.status(200).json({
      success: true,
      medicine: lookupResult.medicine,
      gs1Data: { gtin: gs1.gtin, batchNumber: gs1.batchNumber, expiryDate: gs1.expiryDate, serialNumber: gs1.serialNumber },
      scanId: scanRecord._id,
      preprocessing: preprocessingMeta,
    });

  } catch (err) {
    next(err);
  }
}

/** GET /api/scan/preprocess-health */
export async function preprocessHealth(req: Request, res: Response): Promise<void> {
  const health = await checkPreprocessHealth();
  res.status(health.available ? 200 : 503).json({
    available: health.available,
    details:   health.details ?? null,
  });
}

const multiframeSchema = Joi.object({
  frames:     Joi.array().items(Joi.string().min(100).max(12_000_000)).min(1).max(8).required(),
  scanMethod: Joi.string().valid('camera', 'upload').default('camera'),
  sessionId:  Joi.string().max(100).optional(),
});

/**
 * POST /api/scan/preprocess-multiframe  (experimental)
 *
 * Accepts 2–8 base64-encoded frames captured with slight phone movement.
 * Aligns frames via phase correlation, builds per-pixel minimum composite
 * to suppress specular glare, then runs the standard preprocessing pipeline.
 *
 * Falls back to best single frame when alignment fails or composite offers
 * no improvement.  Returns same schema as /api/scan/preprocess plus a
 * `multiframe` metadata field.
 */
export async function preprocessMultiframeScan(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { error, value } = multiframeSchema.validate(req.body);
    if (error) {
      res.status(400).json({ success: false, error: error.details[0].message });
      return;
    }

    const { frames, scanMethod, sessionId } = value as {
      frames: string[];
      scanMethod: ScanMethod;
      sessionId?: string;
    };

    const ppResult = await preprocessMultiframe(frames, scanMethod);

    if (ppResult.service_unavailable) {
      res.status(503).json({
        success: false,
        error: 'Enhanced scanning service is not running.',
        service_unavailable: true,
      });
      return;
    }

    if (!ppResult.success || !ppResult.text) {
      await recordScan({
        sessionId,
        scanMethod,
        symbology: 'DATA_MATRIX' as ScanSymbology,
        rawData: ppResult.text || '[multiframe_failed]',
        status: 'parse_error',
        errorMessage: ppResult.error || 'Multi-frame preprocessing failed',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.status(422).json({
        success: false,
        error: ppResult.error || 'Barcode too damaged to recover',
        error_type: ppResult.error_type,
        multiframe: ppResult.multiframe,
      });
      return;
    }

    const rawData   = ppResult.text;
    const formatStr = ppResult.format ?? 'UNKNOWN';
    const symbology: ScanSymbology =
      formatStr.toLowerCase().includes('qr')           ? 'QR_CODE'
      : formatStr.toLowerCase().includes('data matrix') ? 'DATA_MATRIX'
      : 'UNKNOWN';

    const gs1 = parseGS1(rawData);

    if (!gs1.isValid) {
      await recordScan({
        sessionId, scanMethod, symbology, rawData,
        status: 'parse_error',
        errorMessage: gs1.errors.join('; '),
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res.status(422).json({
        success: false,
        error: 'Barcode decoded but GS1 identifiers could not be parsed',
        details: gs1.errors,
        multiframe: ppResult.multiframe,
      });
      return;
    }

    const lookupResult = await lookupMedicine({ gtin: gs1.gtin, batchNumber: gs1.batchNumber });
    const scanStatus   = lookupResult.found ? 'success' : 'not_found';

    const scanRecord = await recordScan({
      sessionId, scanMethod, symbology, rawData,
      gs1Data: {
        gtin: gs1.gtin, batchNumber: gs1.batchNumber,
        expiryDate: gs1.expiryDate, serialNumber: gs1.serialNumber, raw: rawData,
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
        gs1Data: { gtin: gs1.gtin, batchNumber: gs1.batchNumber, expiryDate: gs1.expiryDate, serialNumber: gs1.serialNumber },
        scanId: scanRecord._id,
        multiframe: ppResult.multiframe,
      });
      return;
    }

    res.status(200).json({
      success: true,
      medicine: lookupResult.medicine,
      gs1Data: { gtin: gs1.gtin, batchNumber: gs1.batchNumber, expiryDate: gs1.expiryDate, serialNumber: gs1.serialNumber },
      scanId: scanRecord._id,
      preprocessing: {
        winning_stage:  ppResult.winning_stage ?? 'unknown',
        variants_tried: ppResult.variants_tried ?? 0,
        total_ms:       ppResult.total_ms ?? 0,
      },
      multiframe: ppResult.multiframe,
    });
  } catch (err) {
    next(err);
  }
}
