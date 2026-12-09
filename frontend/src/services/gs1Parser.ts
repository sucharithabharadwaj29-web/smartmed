/**
 * Frontend GS1 parser - mirrors backend logic for immediate client-side feedback.
 * Actual authoritative parsing and database lookup is done by the backend.
 */

export interface GS1ParseResult {
  gtin?: string;
  expiryDate?: string;
  expiryDateParsed?: Date;
  batchNumber?: string;
  serialNumber?: string;
  raw: string;
  isValid: boolean;
  errors: string[];
}

const FNC1 = String.fromCharCode(29);

const FIXED_LENGTH_AIS: Record<string, number> = {
  '00': 18, '01': 14, '02': 14, '03': 14, '04': 16,
  '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6,
  '18': 6, '19': 6, '20': 2, '41': 14,
};

const VARIABLE_AIS = new Set([
  '10', '21', '22', '240', '241', '242', '250', '251', '253', '254', '30',
  '37', '400', '401', '410', '411', '412', '90', '91', '92', '93',
]);

export function parseGS1(rawData: string): GS1ParseResult {
  const result: GS1ParseResult = { raw: rawData, isValid: false, errors: [] };
  if (!rawData?.trim()) {
    result.errors.push('Empty data');
    return result;
  }

  let data = rawData.trim().replace(/^\][a-zA-Z][0-9]/, '').replace(/\x1d/g, FNC1).replace(/<GS>/g, FNC1);

  if (data.includes('(')) return parseBracket(data, result);
  return parseRaw(data, result);
}

function parseBracket(data: string, result: GS1ParseResult): GS1ParseResult {
  const regex = /\((\d{2,4})\)([^(]*)/g;
  let match;
  let found = false;
  while ((match = regex.exec(data)) !== null) {
    processAI(match[1], match[2].trim(), result);
    found = true;
  }
  if (!found) result.errors.push('No AIs found');
  result.isValid = !!(result.gtin || result.batchNumber);
  return result;
}

function parseRaw(data: string, result: GS1ParseResult): GS1ParseResult {
  let pos = 0;
  let found = false;
  while (pos < data.length) {
    if (data[pos] === FNC1) { pos++; continue; }
    let ai = '';
    let vl = -1;
    for (const len of [2, 3, 4]) {
      if (pos + len > data.length) continue;
      const c = data.substring(pos, pos + len);
      if (/^\d+$/.test(c)) {
        if (FIXED_LENGTH_AIS[c] !== undefined) { ai = c; vl = FIXED_LENGTH_AIS[c]; break; }
        if (VARIABLE_AIS.has(c)) { ai = c; vl = -1; break; }
      }
    }
    if (!ai) { result.errors.push(`Unknown AI at pos ${pos}`); break; }
    pos += ai.length;
    let value: string;
    if (vl > 0) {
      if (pos + vl > data.length) { result.errors.push(`Short data for AI ${ai}`); break; }
      value = data.substring(pos, pos + vl); pos += vl;
    } else {
      const fi = data.indexOf(FNC1, pos);
      if (fi === -1) { value = data.substring(pos); pos = data.length; }
      else { value = data.substring(pos, fi); pos = fi + 1; }
    }
    processAI(ai, value, result);
    found = true;
  }
  if (!found) result.errors.push('No GS1 AIs parsed');
  result.isValid = !!(result.gtin || result.batchNumber);
  return result;
}

function processAI(ai: string, value: string, result: GS1ParseResult): void {
  if (ai === '01') {
    if (/^\d{14}$/.test(value)) result.gtin = value;
    else result.errors.push(`Bad GTIN: "${value}"`);
  } else if (ai === '17') {
    if (/^\d{6}$/.test(value)) {
      result.expiryDate = value;
      result.expiryDateParsed = parseGS1Date(value) ?? undefined;
    } else result.errors.push(`Bad expiry: "${value}"`);
  } else if (ai === '10') {
    if (value.length > 0) result.batchNumber = value;
  } else if (ai === '21') {
    if (value.length > 0) result.serialNumber = value;
  }
}

export function parseGS1Date(yymmdd: string): Date | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = parseInt(yymmdd.substring(0, 2));
  const mm = parseInt(yymmdd.substring(2, 4));
  let dd = parseInt(yymmdd.substring(4, 6));
  if (mm < 1 || mm > 12) return null;
  const year = yy <= 49 ? 2000 + yy : 1900 + yy;
  if (dd === 0) dd = new Date(year, mm, 0).getDate();
  const d = new Date(year, mm - 1, dd, 23, 59, 59);
  return isNaN(d.getTime()) ? null : d;
}
