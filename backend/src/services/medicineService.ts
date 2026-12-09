import { Medicine, IMedicine } from '../models/Medicine';
import { enrichMedicine, enrichMedicines } from '../utils/medicineUtils';
import { logger } from '../utils/logger';

export interface LookupQuery {
  gtin?: string;
  batchNumber?: string;
  serialNumber?: string;
}

export interface LookupResult {
  found: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  medicine?: any;
  message: string;
}

export async function lookupMedicine(query: LookupQuery): Promise<LookupResult> {
  if (!query.gtin && !query.batchNumber) {
    return { found: false, message: 'At least one of GTIN or batch number is required' };
  }

  try {
    let dbQuery: Record<string, string> = {};

    if (query.gtin && query.batchNumber) {
      dbQuery = { gtin: query.gtin, batchNumber: query.batchNumber };
    } else if (query.gtin) {
      dbQuery = { gtin: query.gtin };
    } else if (query.batchNumber) {
      dbQuery = { batchNumber: query.batchNumber };
    }

    const medicine = await Medicine.findOne(dbQuery).lean();

    if (!medicine) {
      logger.info(`Medicine not found for query: ${JSON.stringify(dbQuery)}`);
      return { found: false, message: 'No medicine record found for the given identifiers' };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const med = medicine as any;
    logger.info(`Medicine found: ${med.name} (${med.gtin}/${med.batchNumber})`);
    return { found: true, medicine: enrichMedicine(medicine), message: 'Medicine found' };
  } catch (error) {
    logger.error('Database lookup error:', error);
    throw error;
  }
}

export async function getMedicineById(id: string): Promise<unknown> {
  const medicine = await Medicine.findById(id).lean();
  return medicine ? enrichMedicine(medicine) : null;
}

/**
 * Update a medicine record by id.
 * Only the provided fields are updated (partial update).
 * GTIN, when supplied, must pass the GS1 Modulo-10 check digit.
 */
export async function updateMedicine(
  id: string,
  updates: Record<string, unknown>
): Promise<{ updated: boolean; medicine?: unknown; message: string }> {
  // Validate GTIN check digit if GTIN is being changed
  if (updates.gtin !== undefined) {
    const { validateGTINCheckDigit } = await import('../services/gs1Parser');
    if (typeof updates.gtin !== 'string' || !validateGTINCheckDigit(updates.gtin)) {
      return { updated: false, message: 'GTIN must be 14 digits with a valid GS1 Modulo-10 check digit' };
    }
  }

  // Uniqueness guard: gtin+batch combination must not collide with another record
  if (updates.gtin !== undefined || updates.batchNumber !== undefined) {
    const existing = await Medicine.findById(id).lean();
    if (!existing) return { updated: false, message: 'Medicine not found' };
    const newGtin  = (updates.gtin as string)        ?? (existing as { gtin: string }).gtin;
    const newBatch = (updates.batchNumber as string)  ?? (existing as { batchNumber: string }).batchNumber;
    const clash = await Medicine.findOne({
      _id: { $ne: id },
      gtin: newGtin,
      batchNumber: newBatch,
    }).lean();
    if (clash) {
      return { updated: false, message: 'Another record already uses this GTIN + batch combination' };
    }
  }

  const updated = await Medicine.findByIdAndUpdate(
    id,
    { $set: updates },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) return { updated: false, message: 'Medicine not found' };
  return { updated: true, medicine: enrichMedicine(updated), message: 'Medicine updated' };
}

/**
 * Delete a medicine record by id.
 * Related scan-history records are preserved (their medicine reference becomes stale/null).
 */
export async function deleteMedicine(
  id: string
): Promise<{ deleted: boolean; message: string }> {
  const deleted = await Medicine.findByIdAndDelete(id).lean();
  if (!deleted) return { deleted: false, message: 'Medicine not found' };
  return { deleted: true, message: 'Medicine deleted' };
}

export async function getAllMedicines(
  page = 1,
  limit = 20,
  search?: string
): Promise<{ medicines: unknown[]; total: number; pages: number }> {
  const query = search
    ? {
        $or: [
          { name: { $regex: search, $options: 'i' } },
          { genericName: { $regex: search, $options: 'i' } },
          { manufacturer: { $regex: search, $options: 'i' } },
          { gtin: { $regex: search, $options: 'i' } },
          { batchNumber: { $regex: search, $options: 'i' } },
        ],
      }
    : {};

  const [medicines, total] = await Promise.all([
    Medicine.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Medicine.countDocuments(query),
  ]);

  return {
    medicines: enrichMedicines(medicines),
    total,
    pages: Math.ceil(total / limit),
  };
}
