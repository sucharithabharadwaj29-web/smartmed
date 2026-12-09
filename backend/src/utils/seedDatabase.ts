/**
 * SmartMed Database Seed
 * ⚠️  ALL RECORDS ARE SYNTHETIC TEST DATA — NOT REAL PHARMACEUTICAL RECORDS ⚠️
 *
 * The first six records match the six generated test barcodes
 * (backend/test-barcodes/medicine_1..6.png, produced by generateTestBarcodes.cjs)
 * so scanning any test barcode returns the corresponding medicine.
 * All GTINs carry valid GS1 Modulo-10 check digits (enforced by gs1Parser).
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { Medicine } from '../models/Medicine';
import { logger } from './logger';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const TEST_MEDICINES = [
  {
    // Matches medicine_1.png (GTIN 08901234567890, batch PCMTEST01, expiry 270630)
    name: 'Paracetamol 650',
    genericName: 'Paracetamol',
    composition: 'Paracetamol 650mg',
    dosageForm: 'Tablet',
    strength: '650mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567890',
    batchNumber: 'PCMTEST01',
    manufacturingDate: new Date('2024-01-01'),
    expiryDate: new Date('2027-06-30'),
    storageConditions: 'Store below 25°C.',
    indications: 'Relief of mild to moderate pain and reduction of fever.',
    contraindications: 'Severe hepatic impairment, known hypersensitivity.',
    sideEffects: 'Generally well tolerated. Rare: skin rash, hepatotoxicity with overdose.',
    activeIngredients: ['Paracetamol'],
    schedule: 'OTC',
    rxRequired: false,
    isTestData: true,
  },
  {
    // Matches medicine_2.png (GTIN 08901234567906, batch METTEST02, expiry 270930)
    name: 'Metformin HCl 500',
    genericName: 'Metformin Hydrochloride',
    composition: 'Metformin Hydrochloride 500mg',
    dosageForm: 'Tablet',
    strength: '500mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567906',
    batchNumber: 'METTEST02',
    manufacturingDate: new Date('2024-02-01'),
    expiryDate: new Date('2027-09-30'),
    storageConditions: 'Store below 30°C in a dry place.',
    indications: 'Management of type 2 diabetes mellitus.',
    contraindications: 'Renal impairment, hepatic failure, known hypersensitivity to metformin.',
    sideEffects: 'Nausea, diarrhea, abdominal discomfort, metallic taste.',
    activeIngredients: ['Metformin Hydrochloride'],
    schedule: 'H',
    rxRequired: true,
    isTestData: true,
  },
  {
    // Matches medicine_3.png (GTIN 08901234567913, batch AMCTEST03, expiry 271231)
    name: 'Amoxiclav 625',
    genericName: 'Amoxicillin + Clavulanic Acid',
    composition: 'Amoxicillin 500mg + Clavulanic Acid 125mg',
    dosageForm: 'Tablet',
    strength: '625mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567913',
    batchNumber: 'AMCTEST03',
    manufacturingDate: new Date('2024-03-01'),
    expiryDate: new Date('2027-12-31'),
    storageConditions: 'Store below 25°C. Protect from light and moisture.',
    indications: 'Treatment of bacterial infections including respiratory tract, urinary tract, skin and soft tissue infections.',
    contraindications: 'Hypersensitivity to penicillins or cephalosporins.',
    sideEffects: 'Nausea, diarrhea, skin rash, vomiting.',
    activeIngredients: ['Amoxicillin', 'Clavulanic Acid'],
    schedule: 'H',
    rxRequired: true,
    isTestData: true,
  },
  {
    // Matches medicine_4.png (GTIN 08901234567920, batch CTZTEST04, expiry 270331)
    name: 'Cetirizine 10',
    genericName: 'Cetirizine Hydrochloride',
    composition: 'Cetirizine Hydrochloride 10mg',
    dosageForm: 'Tablet',
    strength: '10mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567920',
    batchNumber: 'CTZTEST04',
    manufacturingDate: new Date('2024-04-01'),
    expiryDate: new Date('2027-03-31'),
    storageConditions: 'Store below 30°C.',
    indications: 'Relief of symptoms of seasonal and perennial allergic rhinitis, urticaria.',
    contraindications: 'Hypersensitivity to cetirizine or hydroxyzine.',
    sideEffects: 'Drowsiness, dry mouth, headache, fatigue.',
    activeIngredients: ['Cetirizine Hydrochloride'],
    schedule: 'OTC',
    rxRequired: false,
    isTestData: true,
  },
  {
    // Matches medicine_5.png (GTIN 08901234567937, batch ASPTEST05, expiry 251231)
    // Intentionally EXPIRED for testing the expired-medicine UI path.
    name: 'Aspirin 75 (EXPIRED - TEST)',
    genericName: 'Acetylsalicylic Acid',
    composition: 'Acetylsalicylic Acid 75mg',
    dosageForm: 'Tablet',
    strength: '75mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567937',
    batchNumber: 'ASPTEST05',
    manufacturingDate: new Date('2023-01-01'),
    expiryDate: new Date('2025-12-31'),   // already expired
    storageConditions: 'Store below 25°C.',
    indications: 'Antiplatelet therapy for prevention of cardiovascular events.',
    contraindications: 'Active peptic ulcer, haemophilia, children under 12.',
    sideEffects: 'GI irritation, bleeding tendency.',
    activeIngredients: ['Acetylsalicylic Acid'],
    schedule: 'OTC',
    rxRequired: false,
    isTestData: true,
  },
  {
    // Matches medicine_6.png (GTIN 08901234567944, batch AMLTEST06, expiry 261220)
    // Intentionally EXPIRING SOON for testing the expiry-warning UI path.
    name: 'Amlodipine 5 (EXPIRING SOON - TEST)',
    genericName: 'Amlodipine Besylate',
    composition: 'Amlodipine Besylate equivalent to Amlodipine 5mg',
    dosageForm: 'Tablet',
    strength: '5mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567944',
    batchNumber: 'AMLTEST06',
    manufacturingDate: new Date('2024-05-01'),
    expiryDate: new Date('2026-12-20'),   // expiring soon
    storageConditions: 'Store below 25°C.',
    indications: 'Treatment of hypertension and chronic stable angina.',
    contraindications: 'Severe hypotension, cardiogenic shock.',
    sideEffects: 'Peripheral oedema, flushing, headache, palpitations.',
    activeIngredients: ['Amlodipine Besylate'],
    schedule: 'H',
    rxRequired: true,
    isTestData: true,
  },
  {
    // DB-only record (no matching barcode) — valid check-digit GTIN
    name: 'Pantoprazole 40',
    genericName: 'Pantoprazole Sodium',
    composition: 'Pantoprazole Sodium equivalent to Pantoprazole 40mg',
    dosageForm: 'Tablet',
    strength: '40mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567807',
    batchNumber: 'PAN2024003',
    manufacturingDate: new Date('2024-03-01'),
    expiryDate: new Date('2027-03-31'),
    storageConditions: 'Store below 25°C. Protect from light.',
    indications: 'Treatment of gastroesophageal reflux disease (GERD), peptic ulcers.',
    contraindications: 'Hypersensitivity to proton pump inhibitors.',
    sideEffects: 'Headache, diarrhea, nausea, abdominal pain.',
    activeIngredients: ['Pantoprazole Sodium'],
    schedule: 'H',
    rxRequired: true,
    isTestData: true,
  },
  {
    // DB-only record (no matching barcode) — valid check-digit GTIN
    name: 'Atorvastatin 10',
    genericName: 'Atorvastatin Calcium',
    composition: 'Atorvastatin Calcium equivalent to Atorvastatin 10mg',
    dosageForm: 'Tablet',
    strength: '10mg',
    manufacturer: 'SmartMed Test Pharma Ltd.',
    manufacturerAddress: '12 Industrial Estate, Mumbai, Maharashtra 400001',
    gtin: '08901234567852',
    batchNumber: 'ATV2024005',
    manufacturingDate: new Date('2024-02-15'),
    expiryDate: new Date('2027-02-28'),
    storageConditions: 'Store below 25°C. Protect from light and moisture.',
    indications: 'Adjunct therapy for elevated total cholesterol, LDL-C, and prevention of cardiovascular events.',
    contraindications: 'Active liver disease, pregnancy, breastfeeding.',
    sideEffects: 'Myalgia, elevated liver enzymes, headache, constipation.',
    activeIngredients: ['Atorvastatin Calcium'],
    schedule: 'H',
    rxRequired: true,
    isTestData: true,
  },
];

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    logger.error('MONGODB_URI not set in .env');
    process.exit(1);
  }

  try {
    await mongoose.connect(uri);
    logger.info('Connected to MongoDB for seeding');

    // Clear existing test data
    const deleted = await Medicine.deleteMany({ isTestData: true });
    logger.info(`Cleared ${deleted.deletedCount} existing test records`);

    // Insert new test data
    const inserted = await Medicine.insertMany(TEST_MEDICINES);
    logger.info(`✅  Inserted ${inserted.length} synthetic test medicine records`);
    logger.info('⚠️  All records are SYNTHETIC TEST DATA — not real pharmaceutical records');

    // Print GTINs and batch numbers for testing
    for (const med of inserted) {
      logger.info(`  → ${med.name}: GTIN=${med.gtin}, Batch=${med.batchNumber}`);
    }
  } catch (error) {
    logger.error('Seeding failed:', error);
  } finally {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
    process.exit(0);
  }
}

seed();
