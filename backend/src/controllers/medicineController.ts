import { Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { lookupMedicine, getMedicineById, getAllMedicines, updateMedicine, deleteMedicine } from '../services/medicineService';
import { validateGTINCheckDigit } from '../services/gs1Parser';

const lookupSchema = Joi.object({
  gtin: Joi.string().pattern(/^\d{14}$/).optional(),
  batchNumber: Joi.string().min(1).max(20).optional(),
  serialNumber: Joi.string().min(1).max(20).optional(),
}).or('gtin', 'batchNumber');

const updateSchema = Joi.object({
  name:                Joi.string().min(1).max(200),
  genericName:         Joi.string().min(1).max(200),
  composition:         Joi.string().min(1).max(500),
  dosageForm:          Joi.string().valid('Tablet','Capsule','Syrup','Injection','Cream','Ointment','Drops','Inhaler','Patch','Suppository','Other'),
  strength:            Joi.string().min(1).max(50),
  manufacturer:        Joi.string().min(1).max(200),
  manufacturerAddress: Joi.string().allow('').max(500),
  gtin:                Joi.string().pattern(/^\d{14}$/),
  batchNumber:         Joi.string().min(1).max(20),
  manufacturingDate:    Joi.date().iso(),
  expiryDate:          Joi.date().iso(),
  storageConditions:   Joi.string().allow('').max(500),
  indications:         Joi.string().allow('').max(2000),
  contraindications:   Joi.string().allow('').max(2000),
  sideEffects:         Joi.string().allow('').max(2000),
  activeIngredients:   Joi.array().items(Joi.string().min(1).max(100)).max(20),
  schedule:            Joi.string().valid('H', 'H1', 'X', 'G', 'OTC').allow(null),
  rxRequired:          Joi.boolean(),
}).min(1).unknown(false);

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

// ---------------------------------------------------------------------------
// PUT /api/medicines/:id — update a medicine record (partial)
// ---------------------------------------------------------------------------
export async function updateById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = String(req.params['id'] ?? '');
    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      res.status(400).json({ success: false, error: 'Invalid medicine ID format' });
      return;
    }

    const { error, value } = updateSchema.validate(req.body, { abortEarly: false });
    if (error) {
      res.status(400).json({
        success: false,
        error: error.details.map((d) => d.message).join('; '),
      });
      return;
    }

    // Extra GTIN check-digit validation (Joi only checks format)
    if (value.gtin !== undefined && !validateGTINCheckDigit(value.gtin)) {
      res.status(400).json({ success: false, error: 'GTIN check digit is invalid (GS1 Modulo-10)' });
      return;
    }

    const result = await updateMedicine(id, value);

    if (!result.updated) {
      // Distinguish not-found from validation/uniqueness failures
      if (result.message === 'Medicine not found') {
        res.status(404).json({ success: false, error: result.message });
      } else {
        res.status(409).json({ success: false, error: result.message });
      }
      return;
    }

    res.status(200).json({ success: true, medicine: result.medicine, message: result.message });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/medicines/:id — delete a medicine record
// ---------------------------------------------------------------------------
export async function deleteById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = String(req.params['id'] ?? '');
    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      res.status(400).json({ success: false, error: 'Invalid medicine ID format' });
      return;
    }

    const result = await deleteMedicine(id);
    if (!result.deleted) {
      res.status(404).json({ success: false, error: result.message });
      return;
    }

    res.status(200).json({ success: true, message: result.message });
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
