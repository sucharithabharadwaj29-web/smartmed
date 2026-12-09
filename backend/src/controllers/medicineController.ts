import { Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { lookupMedicine, getMedicineById, getAllMedicines } from '../services/medicineService';

const lookupSchema = Joi.object({
  gtin: Joi.string().pattern(/^\d{14}$/).optional(),
  batchNumber: Joi.string().min(1).max(20).optional(),
  serialNumber: Joi.string().min(1).max(20).optional(),
}).or('gtin', 'batchNumber');

function qs(val: unknown): string | undefined {
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
  return undefined;
}

export async function lookup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = lookupSchema.validate(req.body);
    if (error) {
      res.status(400).json({
        success: false,
        error: error.details.map((d) => d.message).join('; '),
      });
      return;
    }

    const result = await lookupMedicine(value);

    if (!result.found) {
      res.status(404).json({
        success: false,
        error: result.message,
        queried: value,
      });
      return;
    }

    res.status(200).json({
      success: true,
      medicine: result.medicine,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = String(req.params['id'] ?? '');

    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      res.status(400).json({ success: false, error: 'Invalid medicine ID format' });
      return;
    }

    const medicine = await getMedicineById(id);
    if (!medicine) {
      res.status(404).json({ success: false, error: 'Medicine not found' });
      return;
    }

    res.status(200).json({ success: true, medicine });
  } catch (err) {
    next(err);
  }
}

export async function listMedicines(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(1, parseInt(String(qs(req.query.page) ?? '1')));
    const limit = Math.min(100, Math.max(1, parseInt(String(qs(req.query.limit) ?? '20'))));
    const search = qs(req.query.search)?.trim();

    const result = await getAllMedicines(page, limit, search);

    res.status(200).json({
      success: true,
      ...result,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
}
