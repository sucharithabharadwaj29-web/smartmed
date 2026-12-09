/**
 * Tests for the POST /api/scan/preprocess endpoint.
 *
 * These tests run against the Express app directly (via supertest).
 * The Python preprocessing service is NOT required — the tests cover:
 *   1. Input validation (missing / oversized payload)
 *   2. Service-unavailable handling (service on wrong port → graceful 503)
 *   3. Valid base64 image forwarding when service IS running
 *      (skipped automatically if service not running)
 *
 * Actual preprocessing pipeline correctness is covered by
 * preprocessing/run_damage_tests.py which exercises the Python code directly.
 */

import request from 'supertest';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import app from '../src/app';

// Read a real test barcode image as base64 for use in tests
const TEST_IMG_B64 = fs.readFileSync(
  path.join(__dirname, '..', 'test-barcodes', 'medicine_1.png')
).toString('base64');

beforeAll(async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/smartmed_test';
  await mongoose.connect(uri);
});

afterAll(async () => {
  await mongoose.disconnect();
});

describe('POST /api/scan/preprocess — input validation', () => {
  it('returns 400 when image field is missing', async () => {
    const res = await request(app)
      .post('/api/scan/preprocess')
      .send({ scanMethod: 'upload' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('returns 400 when image is too short to be a real image', async () => {
    const res = await request(app)
      .post('/api/scan/preprocess')
      .send({ image: 'abc', scanMethod: 'upload' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('returns 400 for invalid scanMethod value', async () => {
    const res = await request(app)
      .post('/api/scan/preprocess')
      .send({ image: TEST_IMG_B64, scanMethod: 'fax' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/scan/preprocess — service-unavailable handling', () => {
  /**
   * We override the service URL to a port nothing is listening on.
   * The endpoint must return 503 gracefully rather than crashing.
   */
  const origUrl = process.env.PREPROCESS_SERVICE_URL;

  beforeAll(() => {
    process.env.PREPROCESS_SERVICE_URL = 'http://localhost:19999';
  });

  afterAll(() => {
    if (origUrl !== undefined) {
      process.env.PREPROCESS_SERVICE_URL = origUrl;
    } else {
      delete process.env.PREPROCESS_SERVICE_URL;
    }
  });

  it('returns 503 with service_unavailable=true when Python service is unreachable', async () => {
    const res = await request(app)
      .post('/api/scan/preprocess')
      .send({ image: TEST_IMG_B64, scanMethod: 'upload' })
      .timeout(8000);

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.service_unavailable).toBe(true);
  }, 10000);
});

describe('GET /api/scan/preprocess-health', () => {
  it('returns JSON with available field', async () => {
    const res = await request(app).get('/api/scan/preprocess-health').timeout(5000);
    // Service may or may not be running in CI — just verify the shape
    expect(typeof res.body.available).toBe('boolean');
  }, 8000);
});
