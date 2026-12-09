
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'path';
import { Medicine } from '../models/Medicine';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const medicines = [
  {
    name: 'Paracetamol 650',
    genericName: 'Paracetamol',
    composition: 'Paracetamol 650 mg',
    dosageForm: 'Tablet',
    strength: '650 mg',
    manufacturer: 'SmartMed Synthetic Test Pharma',
    gtin: '08901234567890',
    batchNumber: 'PCMTEST01',
    manufacturingDate: new Date('2025-01-01T00:00:00Z'),
    expiryDate: new Date('2027-06-30T00:00:00Z'),
    indications: 'Synthetic test record only',
    storageConditions: 'Store in a cool, dry place',
    isTestData: true,
  },
  {
    name: 'Metformin 500',
    genericName: 'Metformin',
    composition: 'Metformin HCl 500 mg',
    dosageForm: 'Tablet',
    strength: '500 mg',
    manufacturer: 'SmartMed Synthetic Test Pharma',
    gtin: '08901234567906',
    batchNumber: 'METTEST02',
    manufacturingDate: new Date('2025-01-01T00:00:00Z'),
    expiryDate: new Date('2027-09-30T00:00:00Z'),
    indications: 'Synthetic test record only',
    storageConditions: 'Store in a cool, dry place',
    isTestData: true,
  },
  {
    name: 'Amoxiclav 625',
    genericName: 'Amoxicillin + Clavulanic Acid',
    composition: 'Amoxicillin 500 mg + Clavulanic Acid 125 mg',
    dosageForm: 'Tablet',
    strength: '625 mg',
    manufacturer: 'SmartMed Synthetic Test Pharma',
    gtin: '08901234567913',
    batchNumber: 'AMCTEST03',
    manufacturingDate: new Date('2025-01-01T00:00:00Z'),
    expiryDate: new Date('2027-12-31T00:00:00Z'),
    indications: 'Synthetic test record only',
    storageConditions: 'Store in a cool, dry place',
    isTestData: true,
  },
  {
    name: 'Cetirizine 10',
    genericName: 'Cetirizine',
    composition: 'Cetirizine 10 mg',
    dosageForm: 'Tablet',
    strength: '10 mg',
    manufacturer: 'SmartMed Synthetic Test Pharma',
    gtin: '08901234567920',
    batchNumber: 'CTZTEST04',
    manufacturingDate: new Date('2025-01-01T00:00:00Z'),
    expiryDate: new Date('2027-03-31T00:00:00Z'),
    indications: 'Synthetic test record only',
    storageConditions: 'Store in a cool, dry place',
    isTestData: true,
  },
  {
    name: 'Aspirin 75 - Expired Test',
    genericName: 'Aspirin',
    composition: 'Aspirin 75 mg',
    dosageForm: 'Tablet',
    strength: '75 mg',
    manufacturer: 'SmartMed Synthetic Test Pharma',
    gtin: '08901234567937',
    batchNumber: 'ASPTEST05',
    manufacturingDate: new Date('2024-01-01T00:00:00Z'),
    expiryDate: new Date('2025-12-31T00:00:00Z'),
    indications: 'Synthetic test record only',
    storageConditions: 'Store in a cool, dry place',
    isTestData: true,
  },
  {
    name: 'Amlodipine 5 - Expiring Soon Test',
    genericName: 'Amlodipine',
    composition: 'Amlodipine 5 mg',
    dosageForm: 'Tablet',
    strength: '5 mg',
    manufacturer: 'SmartMed Synthetic Test Pharma',
    gtin: '08901234567944',
    batchNumber: 'AMLTEST06',
    manufacturingDate: new Date('2025-01-01T00:00:00Z'),
    expiryDate: new Date('2026-12-20T00:00:00Z'),
    indications: 'Synthetic test record only',
    storageConditions: 'Store in a cool, dry place',
    isTestData: true,
  },
];

async function insertMedicines() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error('MONGODB_URI is missing from backend/.env');
  }

  try {
    await mongoose.connect(uri);
    console.log('Connected to SmartMed database');

    for (const medicine of medicines) {
      await Medicine.updateOne(
        {
          gtin: medicine.gtin,
          batchNumber: medicine.batchNumber,
        },
        { $set: medicine },
        { upsert: true, runValidators: true }
      );

      console.log(`Inserted/updated: ${medicine.name}`);
    }

    console.log('\nAll 6 synthetic medicine records are ready.');
  } catch (error) {
    console.error('Insertion failed:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

insertMedicines();
