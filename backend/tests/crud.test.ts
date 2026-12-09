/**
 * Tests for medicine update/delete (CRUD) APIs.
 */
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app';
import { Medicine } from '../src/models/Medicine';

const BASE_MEDICINE = {
  name: 'CRUD Test Medicine',
  genericName: 'Test Generic',
  composition: 'Test Compound 100mg',
  dosageForm: 'Tablet',
  strength: '100mg',
  manufacturer: 'Test Pharma',
  gtin: '09999999999901',           // valid check digit (verified in gs1Parser tests)
  batchNumber: 'CRUDTEST01',
  manufacturingDate: new Date('2024-01-01').toISOString(),
  expiryDate: new Date('2027-12-31').toISOString(),
  isTestData: true,
};

let medicineId = '';

beforeAll(async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/smartmed_test';
  await mongoose.connect(uri);
  await Medicine.deleteMany({ batchNumber: 'CRUDTEST01' });
  const created = await Medicine.create(BASE_MEDICINE);
  medicineId = (created._id as mongoose.Types.ObjectId).toString();
});

afterAll(async () => {
  await Medicine.deleteMany({ batchNumber: 'CRUDTEST01' });
  await mongoose.disconnect();
});

describe('PUT /api/medicines/:id', () => {
  it('updates provided fields and returns the updated record', async () => {
    const res = await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({ strength: '200mg', sideEffects: 'Updated side effects' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.medicine.strength).toBe('200mg');
    expect(res.body.medicine.sideEffects).toBe('Updated side effects');
    // untouched fields remain
    expect(res.body.medicine.name).toBe(BASE_MEDICINE.name);
  });

  it('returns 400 for an invalid field value', async () => {
    const res = await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({ dosageForm: 'NotAForm' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('returns 400 for unknown fields', async () => {
    const res = await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({ bogusField: 'x' });
    expect(res.status).toBe(400);
  });

  it('returns 400 when updating to a GTIN with an invalid check digit', async () => {
    const res = await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({ gtin: '08901234567891' });        // wrong check digit
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('check digit');
  });

  it('accepts a GTIN with a valid check digit', async () => {
    const res = await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({ gtin: '08901234567890' });        // valid, unused elsewhere in this DB
    expect(res.status).toBe(200);
    expect(res.body.medicine.gtin).toBe('08901234567890');
    // restore
    await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({ gtin: BASE_MEDICINE.gtin });
  });

  it('returns 400 for an invalid id format', async () => {
    const res = await request(app).put('/api/medicines/abc').send({ strength: '5mg' });
    expect(res.status).toBe(400);
  });

  it('returns 404 for a non-existent id', async () => {
    const res = await request(app)
      .put('/api/medicines/507f1f77bcf86cd799439011')
      .send({ strength: '5mg' });
    expect(res.status).toBe(404);
  });

  it('returns 400 for an empty update body', async () => {
    const res = await request(app)
      .put(`/api/medicines/${medicineId}`)
      .send({});
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/medicines/:id', () => {
  it('deletes an existing record', async () => {
    // Create a disposable record first
    const temp = await Medicine.create({
      ...BASE_MEDICINE,
      batchNumber: 'CRUDTEST02',
    });
    const tempId = (temp._id as mongoose.Types.ObjectId).toString();

    const res = await request(app).delete(`/api/medicines/${tempId}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // Confirm it is gone
    const gone = await request(app).get(`/api/medicines/${tempId}`);
    expect(gone.status).toBe(404);
  });

  it('returns 404 for a non-existent id', async () => {
    const res = await request(app)
      .delete('/api/medicines/507f1f77bcf86cd799439011');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('returns 400 for an invalid id format', async () => {
    const res = await request(app).delete('/api/medicines/xyz');
    expect(res.status).toBe(400);
  });
});
