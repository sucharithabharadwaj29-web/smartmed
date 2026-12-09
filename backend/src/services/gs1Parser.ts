/**
 * GS1 Application Identifier Parser
 * Supports: (01) GTIN, (17) Expiry, (10) Batch/Lot, (21) Serial
 * Handles FNC1 separators and variable-length fields per GS1 General Specifications.
 */

export interface GS1ParseResult {
  gtin?: string;
  expiryDate?: string;         // YYMMDD string
  expiryDateParsed?: Date;
  batchNumber?: string;
  serialNumber?: string;
  raw: string;
  isValid: boolean;
  errors: string[];
  gtinCheckFailed?: boolean;    // set when (01) was present but check digit invalid
}

/**
 * Validate a GTIN-14 using the standard GS1 Modulo-10 check digit.
 * Weights from the left: 3,1,3,1,… (13 data digits), check = (10 - sum mod 10) mod 10.
 * Returns false for anything that is not 14 digits or fails the check.
 */
export function validateGTINCheckDigit(gtin: string): boolean {
  if (!/^\d{14}$/.test(gtin)) return false;
  const digits = gtin.split('').map(Number);
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += digits[i] * (i % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return digits[13] === expected;
}

// Fixed-length AIs (AI -> length of value excluding AI digits)
const FIXED_LENGTH_AIS: Record<string, number> = {
  '00': 18,  // SSCC
  '01': 14,  // GTIN
  '02': 14,  // GTIN of contained trade items
  '03': 14,
  '04': 16,
  '11': 6,   // Production date
  '12': 6,   // Due date
  '13': 6,   // Packaging date
  '15': 6,   // Best before date
  '16': 6,   // Sell by date
  '17': 6,   // Expiry date
  '18': 6,
  '19': 6,
  '20': 2,
  '31': 6,
  '32': 6,
  '33': 6,
  '34': 6,
  '35': 6,
  '36': 6,
  '41': 14,
};

// FNC1 character (ASCII 29 group separator)
const FNC1 = String.fromCharCode(29);

export function parseGS1(rawData: string): GS1ParseResult {
  const result: GS1ParseResult = {
    raw: rawData,
    isValid: false,
    errors: [],
  };

  if (!rawData || rawData.trim().length === 0) {
    result.errors.push('Empty barcode data');
    return result;
  }

  // Normalize: remove surrounding whitespace, replace GS (ASCII 29) with FNC1 marker
  let data = rawData.trim();

  // Strip leading format indicators (e.g. "]d2" for DataMatrix, "]Q3" for QR)
  data = data.replace(/^\][a-zA-Z][0-9]/, '');

  // Replace common FNC1 separator representations
  data = data.replace(/\x1d/g, FNC1); // GS character
  data = data.replace(/<GS>/g, FNC1);

  // If data doesn't start with a known AI bracket format, check for plain GS1
  // Some encoders include the AI in brackets: (01)...(17)...(10)...
  if (data.includes('(')) {
    return parseBracketFormat(data, result);
  }

  return parseDataString(data, result);
}

function parseBracketFormat(data: string, result: GS1ParseResult): GS1ParseResult {
  // Match (AI)value pairs
  const regex = /\((\d{2,4})\)([^(]*)/g;
  let match;
  let hasAnyAI = false;

  while ((match = regex.exec(data)) !== null) {
    const ai = match[1];
    const value = match[2].trim();
    hasAnyAI = true;
    processAI(ai, value, result);
  }

  if (!hasAnyAI) {
    result.errors.push('No GS1 Application Identifiers found in bracket format');
    return result;
  }

  result.isValid = validateResult(result);
  return result;
}

function parseDataString(data: string, result: GS1ParseResult): GS1ParseResult {
  let pos = 0;
  let hasAnyAI = false;

  while (pos < data.length) {
    // Skip FNC1 separators
    if (data[pos] === FNC1) {
      pos++;
      continue;
    }

    // Try to read AI (2-4 digits)
    let ai = '';
    let valueLength = -1;

    // Try 2-digit AI first, then 3, then 4
    for (const len of [2, 3, 4]) {
      if (pos + len > data.length) continue;
      const candidate = data.substring(pos, pos + len);
      if (/^\d+$/.test(candidate)) {
        if (FIXED_LENGTH_AIS[candidate] !== undefined) {
          ai = candidate;
          valueLength = FIXED_LENGTH_AIS[candidate];
          break;
        }
        // Variable length AIs - try common ones
        if (isVariableLengthAI(candidate)) {
          ai = candidate;
          valueLength = -1; // variable
          break;
        }
      }
    }

    if (!ai) {
      // Can't parse at this position, advance
      result.errors.push(`Unknown AI at position ${pos}: "${data.substring(pos, pos + 4)}"`);
      break;
    }

    pos += ai.length;

    let value: string;
    if (valueLength > 0) {
      // Fixed length
      if (pos + valueLength > data.length) {
        result.errors.push(`Insufficient data for AI ${ai}`);
        break;
      }
      value = data.substring(pos, pos + valueLength);
      pos += valueLength;
    } else {
      // Variable length: read until FNC1 or end of string
      const fnc1Pos = data.indexOf(FNC1, pos);
      if (fnc1Pos === -1) {
        value = data.substring(pos);
        pos = data.length;
      } else {
        value = data.substring(pos, fnc1Pos);
        pos = fnc1Pos + 1;
      }
    }

    hasAnyAI = true;
    processAI(ai, value, result);
  }

  if (!hasAnyAI) {
    result.errors.push('No GS1 Application Identifiers could be parsed');
    return result;
  }

  result.isValid = validateResult(result);
  return result;
}

function isVariableLengthAI(ai: string): boolean {
  const variableAIs = ['10', '21', '22', '240', '241', '242', '243', '250', '251', '253', '254', '255',
    '30', '37', '390', '391', '392', '393', '394', '395', '400', '401', '402', '403',
    '410', '411', '412', '413', '414', '415', '416', '417', '420', '421', '422',
    '423', '424', '425', '426', '427', '7001', '7002', '7003', '7004', '7005',
    '7006', '7007', '7008', '7009', '7010', '8001', '8002', '8003', '8004',
    '8005', '8006', '8007', '8008', '8009', '8010', '8011', '8012', '8013',
    '8017', '8018', '8019', '8020', '8026', '90', '91', '92', '93', '94',
    '95', '96', '97', '98', '99'];
  return variableAIs.includes(ai);
}

function processAI(ai: string, value: string, result: GS1ParseResult): void {
  switch (ai) {
    case '01':
      if (/^\d{14}$/.test(value)) {
        if (validateGTINCheckDigit(value)) {
          result.gtin = value;
        } else {
          result.gtinCheckFailed = true;
          result.errors.push(`Invalid GTIN check digit: "${value}" (expected GS1 Modulo-10 check)`);
        }
      } else {
        result.errors.push(`Invalid GTIN format: "${value}" (expected 14 digits)`);
      }
      break;

    case '17':
      if (/^\d{6}$/.test(value)) {
        result.expiryDate = value;
        result.expiryDateParsed = parseGS1Date(value) ?? undefined;
        if (!result.expiryDateParsed) {
          result.errors.push(`Invalid expiry date: "${value}"`);
        }
      } else {
        result.errors.push(`Invalid expiry date format: "${value}" (expected YYMMDD)`);
      }
      break;

    case '10':
      if (value.length > 0 && value.length <= 20) {
        result.batchNumber = value;
      } else {
        result.errors.push(`Invalid batch number length: "${value}"`);
      }
      break;

    case '21':
      if (value.length > 0 && value.length <= 20) {
        result.serialNumber = value;
      } else {
        result.errors.push(`Invalid serial number length: "${value}"`);
      }
      break;

    // Known but unhandled AIs - silently ignore
    default:
      break;
  }
}

/**
 * Parse GS1 date format YYMMDD.
 * Per GS1 spec: year 00-49 = 2000-2049, 50-99 = 1950-1999.
 * Day 00 = last day of the month.
 */
export function parseGS1Date(yymmdd: string): Date | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;

  const yy = parseInt(yymmdd.substring(0, 2), 10);
  const mm = parseInt(yymmdd.substring(2, 4), 10);
  let dd = parseInt(yymmdd.substring(4, 6), 10);

  if (mm < 1 || mm > 12) return null;

  const year = yy <= 49 ? 2000 + yy : 1900 + yy;

  // Day 00 = last day of month
  if (dd === 0) {
    // Last day of given month
    const lastDay = new Date(year, mm, 0).getDate();
    dd = lastDay;
  }

  const date = new Date(year, mm - 1, dd, 23, 59, 59);
  if (isNaN(date.getTime())) return null;
  return date;
}

function validateResult(result: GS1ParseResult): boolean {
  // A GTIN with a failed check digit makes the whole scan invalid —
  // we must never perform a medicine lookup with an unverified GTIN.
  if (result.gtinCheckFailed) return false;
  // A valid scan must have at least a GTIN or batch number
  return !!(result.gtin || result.batchNumber);
}

export function formatExpiryForDisplay(yymmdd: string): string {
  const date = parseGS1Date(yymmdd);
  if (!date) return yymmdd;
  return date.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function isExpired(expiryDate: Date): boolean {
  return expiryDate < new Date();
}

export function isExpiringSoon(expiryDate: Date, daysThreshold = 30): boolean {
  const threshold = new Date();
  threshold.setDate(threshold.getDate() + daysThreshold);
  return expiryDate < threshold && expiryDate >= new Date();
}
