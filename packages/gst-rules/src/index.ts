/**
 * @erp/gst-rules — the single source of truth for Indian GST maths.
 * Pure functions only. Money and quantities are decimal strings, never floats.
 * Rates/thresholds are passed in by the caller (they come from dated config tables).
 */
import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Num = string | number | Decimal;

export const D = (v: Num | null | undefined): Decimal => new Decimal(v === null || v === undefined || v === '' ? 0 : v);
export const r2 = (v: Num): string => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
export const sum = (vals: Num[]): Decimal => vals.reduce<Decimal>((a, v) => a.plus(D(v)), new Decimal(0));

/** GST state codes (first two digits of a GSTIN). */
export const STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '97': 'Other Territory',
};

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Computes the 15th (checksum) character for the first 14 characters of a GSTIN. */
export function gstinCheckChar(first14: string): string {
  const s = first14.toUpperCase();
  if (s.length !== 14) throw new Error('GSTIN body must be 14 characters');
  let total = 0;
  for (let i = 0; i < 14; i++) {
    const v = GSTIN_CHARS.indexOf(s[i]);
    if (v < 0) throw new Error(`Invalid GSTIN character "${s[i]}"`);
    const product = v * (i % 2 === 0 ? 1 : 2);
    total += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (total % 36)) % 36];
}

export interface GstinResult {
  valid: boolean;
  error?: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
}

export function validateGstin(input: string): GstinResult {
  const g = (input ?? '').trim().toUpperCase();
  if (g.length !== 15) return { valid: false, error: 'GSTIN must be exactly 15 characters' };
  if (!GSTIN_REGEX.test(g)) return { valid: false, error: 'GSTIN format is wrong (expected 2 digits + PAN + entity code + Z + check)' };
  const stateCode = g.slice(0, 2);
  if (!STATE_CODES[stateCode]) return { valid: false, error: `Unknown state code ${stateCode}` };
  const expected = gstinCheckChar(g.slice(0, 14));
  // Don't reveal the "expected" check character: changing only the last character produces a GSTIN that doesn't exist.
  if (expected !== g[14]) return { valid: false, error: 'Check digit does not match: at least one character is mistyped. Copy the GSTIN exactly from your GST registration certificate (REG-06).' };
  return { valid: true, stateCode, stateName: STATE_CODES[stateCode], pan: g.slice(2, 12) };
}

/** Characters commonly confused when typing a GSTIN from paper. */
const CONFUSABLE: Record<string, string[]> = {
  O: ['0', 'Q', 'D'], '0': ['O', 'D', 'Q'], D: ['0', 'O'], Q: ['0', 'O'],
  I: ['1', 'L'], '1': ['I', 'L'], L: ['1', 'I'],
  S: ['5'], '5': ['S'], B: ['8'], '8': ['B'], Z: ['2'], '2': ['Z'], G: ['6'], '6': ['G'],
};

/**
 * Typo hints for a GSTIN that fails validation: single look-alike swaps (e.g. O↔0, I↔1, S↔5)
 * that would make it valid. The check character is never changed, so hints only fix genuine typos.
 */
export function suggestGstinFixes(input: string): string[] {
  const g = (input ?? '').trim().toUpperCase();
  if (g.length !== 15 || validateGstin(g).valid) return [];
  const out = new Set<string>();
  for (let i = 0; i < 14; i++) {
    for (const alt of CONFUSABLE[g[i]] ?? []) {
      const cand = g.slice(0, i) + alt + g.slice(i + 1);
      if (validateGstin(cand).valid) out.add(cand);
    }
  }
  return [...out].slice(0, 3);
}

export interface PlaceOfSupply {
  posStateCode: string;
  intraState: boolean;
}

/**
 * Place of supply for goods delivered to the buyer.
 * Unregistered buyers without a stated location (counter walk-ins) are treated as the supplier's state.
 */
export function placeOfSupply(supplierStateCode: string, buyerStateCode?: string | null): PlaceOfSupply {
  const pos = buyerStateCode || supplierStateCode;
  return { posStateCode: pos, intraState: pos === supplierStateCode };
}

export interface LineInput {
  qty: Num;
  rate: Num;
  gstRate: Num; // percent, e.g. 18
  discountPct?: Num;
}

export interface LineTax {
  gross: string;
  discount: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  tax: string;
  total: string;
}

/** Line tax: per-line rounding to 2 decimals, half-up. Intra-state splits equally into CGST + SGST. */
export function computeLine(line: LineInput, intraState: boolean): LineTax {
  const gross = D(line.qty).times(D(line.rate));
  const discount = gross.times(D(line.discountPct ?? 0)).dividedBy(100).toDecimalPlaces(2);
  const taxable = gross.minus(discount).toDecimalPlaces(2);
  let cgst = new Decimal(0), sgst = new Decimal(0), igst = new Decimal(0);
  if (intraState) {
    cgst = taxable.times(D(line.gstRate)).dividedBy(200).toDecimalPlaces(2);
    sgst = cgst;
  } else {
    igst = taxable.times(D(line.gstRate)).dividedBy(100).toDecimalPlaces(2);
  }
  const tax = cgst.plus(sgst).plus(igst);
  return {
    gross: r2(gross), discount: r2(discount), taxable: r2(taxable),
    cgst: r2(cgst), sgst: r2(sgst), igst: r2(igst), tax: r2(tax), total: r2(taxable.plus(tax)),
  };
}

export interface InvoiceTotals {
  lines: LineTax[];
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  tax: string;
  beforeRounding: string;
  roundOff: string;
  grandTotal: string;
}

/** Invoice totals; the grand total is rounded to the nearest rupee with an explicit round-off line. */
export function computeInvoice(lines: LineInput[], intraState: boolean): InvoiceTotals {
  const computed = lines.map((l) => computeLine(l, intraState));
  const taxable = sum(computed.map((l) => l.taxable));
  const cgst = sum(computed.map((l) => l.cgst));
  const sgst = sum(computed.map((l) => l.sgst));
  const igst = sum(computed.map((l) => l.igst));
  const before = taxable.plus(cgst).plus(sgst).plus(igst);
  const grand = before.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return {
    lines: computed,
    taxable: r2(taxable), cgst: r2(cgst), sgst: r2(sgst), igst: r2(igst),
    tax: r2(cgst.plus(sgst).plus(igst)),
    beforeRounding: r2(before), roundOff: r2(grand.minus(before)), grandTotal: r2(grand),
  };
}

/** Indian financial year label for a date, e.g. 2026-11-28 → "2627". */
export function financialYear(date: Date): string {
  const y = date.getFullYear();
  const start = date.getMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}

/** CGST Rule 46: invoice numbers at most 16 characters. */
export function isValidInvoiceNumber(no: string): boolean {
  return no.length > 0 && no.length <= 16 && /^[A-Za-z0-9/-]+$/.test(no);
}
