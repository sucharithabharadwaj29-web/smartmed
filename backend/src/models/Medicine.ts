import mongoose, { Document, Schema } from 'mongoose';

export interface IMedicine extends Document {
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
  manufacturingDate: Date;
  expiryDate: Date;
  storageConditions?: string;
  indications?: string;
  contraindications?: string;
  sideEffects?: string;
  activeIngredients?: string[];
  schedule?: string;
  rxRequired?: boolean;
  isTestData: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const MedicineSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Medicine name is required'],
      trim: true,
      index: true,
    },
    genericName: {
      type: String,
      required: [true, 'Generic name is required'],
      trim: true,
    },
    composition: {
      type: String,
      required: [true, 'Composition is required'],
      trim: true,
    },
    dosageForm: {
      type: String,
      required: [true, 'Dosage form is required'],
      enum: ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Cream', 'Ointment', 'Drops', 'Inhaler', 'Patch', 'Suppository', 'Other'],
    },
    strength: {
      type: String,
      required: [true, 'Strength is required'],
      trim: true,
    },
    manufacturer: {
      type: String,
      required: [true, 'Manufacturer is required'],
      trim: true,
    },
    manufacturerAddress: {
      type: String,
      trim: true,
    },
    gtin: {
      type: String,
      required: [true, 'GTIN is required'],
      match: [/^\d{14}$/, 'GTIN must be 14 digits'],
      index: true,
    },
    batchNumber: {
      type: String,
      required: [true, 'Batch number is required'],
      trim: true,
      index: true,
    },
    serialNumber: {
      type: String,
      trim: true,
    },
    manufacturingDate: {
      type: Date,
      required: [true, 'Manufacturing date is required'],
    },
    expiryDate: {
      type: Date,
      required: [true, 'Expiry date is required'],
    },
    storageConditions: {
      type: String,
      trim: true,
    },
    indications: {
      type: String,
      trim: true,
    },
    contraindications: {
      type: String,
      trim: true,
    },
    sideEffects: {
      type: String,
      trim: true,
    },
    activeIngredients: [String],
    schedule: {
      type: String,
      enum: ['H', 'H1', 'X', 'G', 'OTC', null],
    },
    rxRequired: {
      type: Boolean,
      default: false,
    },
    isTestData: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Compound index for fast batch lookups
MedicineSchema.index({ gtin: 1, batchNumber: 1 }, { unique: true });

// Virtual: expiry status
MedicineSchema.virtual('expiryStatus').get(function () {
  const now = new Date();
  const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  if (this.expiryDate < now) return 'expired';
  if (this.expiryDate < thirtyDaysFromNow) return 'expiring_soon';
  return 'valid';
});

MedicineSchema.virtual('daysUntilExpiry').get(function () {
  const now = new Date();
  const diff = this.expiryDate.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
});

export const Medicine = mongoose.model('Medicine', MedicineSchema);
