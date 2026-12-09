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
