import { parseGS1, parseGS1Date, validateGTINCheckDigit } from '../src/services/gs1Parser';

describe('GS1 Parser', () => {
  describe('validateGTINCheckDigit', () => {
    it('accepts a known-valid GTIN-14 (test barcode 1)', () => {
      expect(validateGTINCheckDigit('08901234567890')).toBe(true);
    });

    it('accepts other known-valid GTINs (test barcodes 2–6, seed records)', () => {
      expect(validateGTINCheckDigit('08901234567906')).toBe(true);
      expect(validateGTINCheckDigit('08901234567913')).toBe(true);
      expect(validateGTINCheckDigit('08901234567920')).toBe(true);
      expect(validateGTINCheckDigit('08901234567937')).toBe(true);
      expect(validateGTINCheckDigit('08901234567944')).toBe(true);
      expect(validateGTINCheckDigit('08901234567807')).toBe(true);
      expect(validateGTINCheckDigit('08901234567852')).toBe(true);
      expect(validateGTINCheckDigit('09999999999901')).toBe(true);
    });

    it('rejects a GTIN with a wrong check digit', () => {
      // Same body as the valid 08901234567890, but check digit 1 instead of 0
      expect(validateGTINCheckDigit('08901234567891')).toBe(false);
    });

    it('rejects the legacy invalid seed sequence 0890123456789X', () => {
      expect(validateGTINCheckDigit('08901234567891')).toBe(false);
      expect(validateGTINCheckDigit('08901234567892')).toBe(false);
      expect(validateGTINCheckDigit('08901234567897')).toBe(false);
    });

    it('rejects non-14-digit input', () => {
      expect(validateGTINCheckDigit('123')).toBe(false);
      expect(validateGTINCheckDigit('')).toBe(false);
      expect(validateGTINCheckDigit('0890123456789')).toBe(false);      // 13 digits
      expect(validateGTINCheckDigit('089012345678901')).toBe(false);   // 15 digits
    });

    it('rejects non-numeric input', () => {
      expect(validateGTINCheckDigit('08901234567AB9')).toBe(false);
    });
  });

  describe('parseGS1 GTIN check-digit enforcement', () => {
    it('marks a scan invalid when the GTIN check digit is wrong', () => {
      const result = parseGS1('(01)08901234567891(17)260131(10)BATCH1');
      expect(result.isValid).toBe(false);
      expect(result.gtin).toBeUndefined();
      expect(result.errors.some((e) => e.includes('check digit'))).toBe(true);
    });

    it('still accepts a valid GTIN scan', () => {
      const result = parseGS1('(01)08901234567890(17)260131(10)BATCH1');
      expect(result.isValid).toBe(true);
      expect(result.gtin).toBe('08901234567890');
    });

    it('does not allow a bad GTIN to be rescued by a batch number', () => {
      const result = parseGS1('(01)08901234567891(10)BATCH1');
      expect(result.gtinCheckFailed).toBe(true);
      expect(result.isValid).toBe(false);   // lookup must never happen
    });
  });

  describe('parseGS1Date', () => {
    it('parses a standard YYMMDD date correctly', () => {
      const date = parseGS1Date('260131');
      expect(date).not.toBeNull();
      expect(date!.getFullYear()).toBe(2026);
      expect(date!.getMonth()).toBe(0); // January
      expect(date!.getDate()).toBe(31);
    });

    it('interprets day 00 as last day of month', () => {
      const date = parseGS1Date('260200'); // Feb 2026
      expect(date).not.toBeNull();
      expect(date!.getDate()).toBe(28); // 2026 is not leap year
    });

    it('handles year >= 50 as 1900s', () => {
      const date = parseGS1Date('991231');
      expect(date!.getFullYear()).toBe(1999);
    });

    it('returns null for invalid month', () => {
      expect(parseGS1Date('261331')).toBeNull();
    });

    it('returns null for non-numeric input', () => {
      expect(parseGS1Date('ABCDEF')).toBeNull();
    });

    it('returns null for wrong length', () => {
      expect(parseGS1Date('2601')).toBeNull();
    });
  });

  describe('parseGS1 - bracket format', () => {
    it('parses GTIN from bracket format', () => {
      const result = parseGS1('(01)08901234567890');
      expect(result.isValid).toBe(true);
      expect(result.gtin).toBe('08901234567890');
    });

    it('parses full GS1 record with GTIN, expiry, and batch', () => {
      const result = parseGS1('(01)08901234567890(17)260131(10)AMC2024001');
      expect(result.isValid).toBe(true);
      expect(result.gtin).toBe('08901234567890');
      expect(result.expiryDate).toBe('260131');
      expect(result.batchNumber).toBe('AMC2024001');
    });

    it('parses serial number', () => {
      const result = parseGS1('(01)08901234567890(17)260131(10)AMC2024001(21)SN123456');
      expect(result.serialNumber).toBe('SN123456');
    });

    it('reports error for invalid GTIN length', () => {
      const result = parseGS1('(01)12345');
      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe('parseGS1 - raw data string format', () => {
    it('parses raw GS1 data string without brackets', () => {
      // Format: AI + value concatenated
      const data = '0108901234567890' + '17260131' + String.fromCharCode(29) + '10AMC2024001';
      const result = parseGS1(data);
      expect(result.gtin).toBe('08901234567890');
      expect(result.expiryDate).toBe('260131');
      expect(result.batchNumber).toBe('AMC2024001');
      expect(result.isValid).toBe(true);
    });

    it('handles FNC1 group separator between variable-length fields', () => {
      const FNC1 = String.fromCharCode(29);
      const data = `0108901234567890${FNC1}10BATCH001${FNC1}21SERIAL001`;
      const result = parseGS1(data);
      expect(result.gtin).toBe('08901234567890');
      expect(result.batchNumber).toBe('BATCH001');
      expect(result.serialNumber).toBe('SERIAL001');
    });
  });

  describe('edge cases', () => {
    it('returns invalid for empty string', () => {
      const result = parseGS1('');
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Empty barcode data');
    });

    it('handles data with only batch number as valid', () => {
      const result = parseGS1('(10)TESTBATCH');
      expect(result.isValid).toBe(true);
      expect(result.batchNumber).toBe('TESTBATCH');
      expect(result.gtin).toBeUndefined();
    });

    it('reports error when neither GTIN nor batch is present', () => {
      const result = parseGS1('(21)SERIALONLY');
      expect(result.isValid).toBe(false);
    });

    it('strips format indicator prefix', () => {
      const result = parseGS1(']d2(01)08901234567890(17)260131(10)BATCH1');
      expect(result.gtin).toBe('08901234567890');
    });
  });
});
