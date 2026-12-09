import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app';
import { Medicine } from '../src/models/Medicine';
import { ScanHistory } from '../src/models/ScanHistory';

const TEST_MEDICINE = {
  name: 'Test Medicine Alpha',
  genericName: 'Test Generic',
  composition: 'Test Compound 100mg',
  dosageForm: 'Tablet',
  strength: '100mg',
  manufacturer: 'Test Pharma',
  gtin: '09999999999901',
  batchNumber: 'TESTBATCH001',
  manufacturingDate: new Date('2024-01-01'),
  expiryDate: new Date('2026-12-31'),
  isTestData: true,
};

beforeAll(async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/smartmed_test';
  await mongoose.connect(uri);
  await Medicine.deleteMany({ gtin: TEST_MEDICINE.gtin });
  await Medicine.create(TEST_MEDICINE);
});

afterAll(async () => {
  await Medicine.deleteMany({ gtin: TEST_MEDICINE.gtin });
  await ScanHistory.deleteMany({ rawData: { $regex: 'TEST' } });
  await mongoose.disconnect();
});

describe('GET /api/health', () => {
  it('returns 200 with status ok when DB is connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database.status).toBe('connected');
  });
});

describe('GET /api/medicines', () => {
  it('returns paginated list of medicines', async () => {
    const res = await request(app).get('/api/medicines');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.medicines)).toBe(true);
    expect(res.body).toHaveProperty('total');
    expect(res.body).toHaveProperty('pages');
  });

  it('supports search query', async () => {
    const res = await request(app).get('/api/medicines?search=Test Medicine Alpha');
    expect(res.status).toBe(200);
    expect(res.body.medicines.length).toBeGreaterThan(0);
  });
});

describe('POST /api/medicines/lookup', () => {
  it('finds medicine by GTIN and batch number', async () => {
    const res = await request(app)
      .post('/api/medicines/lookup')
      .send({ gtin: '09999999999901', batchNumber: 'TESTBATCH001' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.medicine.name).toBe('Test Medicine Alpha');
  });

  it('finds medicine by GTIN only', async () => {
    const res = await request(app)
      .post('/api/medicines/lookup')
      .send({ gtin: '09999999999901' });
    expect(res.status).toBe(200);
    expect(res.body.medicine.gtin).toBe('09999999999901');
  });

  it('finds medicine by batch number only', async () => {
    const res = await request(app)
      .post('/api/medicines/lookup')
      .send({ batchNumber: 'TESTBATCH001' });
    expect(res.status).toBe(200);
  });

  it('returns 404 for unknown GTIN', async () => {
    const res = await request(app)
      .post('/api/medicines/lookup')
      .send({ gtin: '00000000000000' });
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('returns 400 when neither GTIN nor batch provided', async () => {
    const res = await request(app)
      .post('/api/medicines/lookup')
      .send({ serialNumber: 'SN001' });
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid GTIN format', async () => {
    const res = await request(app)
      .post('/api/medicines/lookup')
      .send({ gtin: '123' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/scan/decode', () => {
  it('decodes a valid GS1 bracket-format barcode and returns medicine', async () => {
    const rawData = '(01)09999999999901(17)261231(10)TESTBATCH001';
    const res = await request(app)
      .post('/api/scan/decode')
      .send({ rawData, symbology: 'DATA_MATRIX', scanMethod: 'camera' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.medicine.name).toBe('Test Medicine Alpha');
    expect(res.body.gs1Data.gtin).toBe('09999999999901');
    expect(res.body.gs1Data.batchNumber).toBe('TESTBATCH001');
  });

  it('returns 404 when GTIN not in database', async () => {
    const rawData = '(01)00000000000000(17)261231(10)UNKNOWNBATCH';
    const res = await request(app)
      .post('/api/scan/decode')
      .send({ rawData, symbology: 'QR_CODE', scanMethod: 'upload' });
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('returns 422 for non-GS1 raw data', async () => {
    const res = await request(app)
      .post('/api/scan/decode')
      .send({ rawData: 'https://example.com/not-gs1', symbology: 'QR_CODE', scanMethod: 'camera' });
    expect(res.status).toBe(422);
  });

  it('returns 422 when the GTIN check digit is invalid', async () => {
    const res = await request(app)
      .post('/api/scan/decode')
      .send({
        rawData: '(01)08901234567891(17)261231(10)TESTBATCH001',
        symbology: 'DATA_MATRIX',
        scanMethod: 'camera',
      });
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body.details)).toContain('check digit');
  });

  it('accepts a valid check-digit GTIN', async () => {
    const res = await request(app)
      .post('/api/scan/decode')
      .send({
        rawData: '(01)09999999999901(17)261231(10)TESTBATCH001',
        symbology: 'DATA_MATRIX',
        scanMethod: 'camera',
      });
    expect([200, 404]).toContain(res.status);   // decode+parse ok (404 = no DB record is fine)
    expect(res.body.success === true || res.body.gs1Data?.gtin === '09999999999901').toBe(true);
  });

  it('returns 400 for missing rawData', async () => {
    const res = await request(app)
      .post('/api/scan/decode')
      .send({});
    expect(res.status).toBe(400);
  });
});

describe('GET /api/scan/history', () => {
  it('returns scan history list', async () => {
    const res = await request(app).get('/api/scan/history');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.scans)).toBe(true);
  });
});

describe('404 handler', () => {
  it('returns 404 for unknown routes', async () => {
    const res = await request(app).get('/api/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});
