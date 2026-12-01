import { describe, expect, it } from 'vitest';
import {
  computeInvoice, computeLine, financialYear, gstinCheckChar, isValidInvoiceNumber, placeOfSupply, suggestGstinFixes, validateGstin,
} from './index';

describe('GSTIN', () => {
  it('accepts a GSTIN with a correct check digit', () => {
    const body = '27AAPFU0939F1Z';
    const g = body + gstinCheckChar(body);
    expect(validateGstin(g)).toMatchObject({ valid: true, stateCode: '27', stateName: 'Maharashtra', pan: 'AAPFU0939F' });
  });

  it('matches the commonly published sample 27AAPFU0939F1ZV', () => {
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V');
  });

  it('rejects a wrong check digit', () => {
    const r = validateGstin('27AAPFU0939F1ZA');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/Check digit/);
  });

  it('rejects bad format, length and state code', () => {
    expect(validateGstin('27AAPFU0939F1Z').valid).toBe(false);
    expect(validateGstin('2AAAPFU0939F1ZV').valid).toBe(false);
    const body = '99AAPFU0939F1Z';
    expect(validateGstin(body + gstinCheckChar(body)).error).toMatch(/state code/);
  });

  it('rejects the fake sample pattern without revealing a check character', () => {
    const r = validateGstin('33ABCDE1234F1Z5');
    expect(r.valid).toBe(false);
    expect(r.error).not.toMatch(/should be/);
  });

  it('suggests look-alike typo fixes (O↔0, I↔1 …) but never edits the check character', () => {
    // Real sample 27AAPFU0939F1ZV with the digit 0 mistyped as letter O
    expect(suggestGstinFixes('27AAPFUO939F1ZV')).toContain('27AAPFU0939F1ZV');
    for (const s of suggestGstinFixes('33ABCDE1234F1Z5')) expect(s.endsWith('5')).toBe(true);
    expect(suggestGstinFixes('27AAPFU0939F1ZV')).toEqual([]);
  });

  it('is case-insensitive and trims', () => {
    expect(validateGstin(' 27aapfu0939f1zv ').valid).toBe(true);
  });
});

describe('place of supply', () => {
  it('same state → intra', () => expect(placeOfSupply('27', '27').intraState).toBe(true));
  it('different state → inter', () => expect(placeOfSupply('27', '24')).toEqual({ posStateCode: '24', intraState: false }));
  it('walk-in without state → supplier state', () => expect(placeOfSupply('27', null).intraState).toBe(true));
});

describe('tax computation', () => {
  it('splits intra-state tax into equal CGST + SGST', () => {
    const l = computeLine({ qty: '3', rate: '145', gstRate: '18' }, true);
    expect(l).toMatchObject({ taxable: '435.00', cgst: '39.15', sgst: '39.15', igst: '0.00', total: '513.30' });
  });

  it('uses IGST for inter-state', () => {
    const l = computeLine({ qty: '500', rate: '68', gstRate: '18' }, false);
    expect(l).toMatchObject({ taxable: '34000.00', igst: '6120.00', total: '40120.00' });
  });

  it('applies discount before tax, half-up rounding per line', () => {
    const l = computeLine({ qty: '1', rate: '99.99', gstRate: '5', discountPct: '2.5' }, true);
    expect(l.discount).toBe('2.50');
    expect(l.taxable).toBe('97.49');
    expect(l.cgst).toBe('2.44'); // 97.49 * 2.5% = 2.43725 → 2.44
  });

  it('rounds the invoice to the nearest rupee with a round-off line', () => {
    const inv = computeInvoice([
      { qty: '1', rate: '100.30', gstRate: '18' },
      { qty: '2', rate: '10.10', gstRate: '5' },
    ], true);
    expect(inv.taxable).toBe('120.50');
    // 100.30 @18% → 9.03 + 9.03 ; 20.20 @5% → 0.51 + 0.51 (0.505 half-up)
    expect(inv.beforeRounding).toBe('139.58');
    expect(inv.grandTotal).toBe('140.00');
    expect(inv.roundOff).toBe('0.42');
  });

  it('never drifts with float-unfriendly values', () => {
    const inv = computeInvoice(Array.from({ length: 10 }, () => ({ qty: '0.1', rate: '0.1', gstRate: '18' })), false);
    expect(inv.taxable).toBe('0.10');
  });
});

describe('misc', () => {
  it('financial year label', () => {
    expect(financialYear(new Date(2026, 10, 28))).toBe('2627');
    expect(financialYear(new Date(2027, 2, 31))).toBe('2627');
    expect(financialYear(new Date(2027, 3, 1))).toBe('2728');
  });
  it('invoice number length rule', () => {
    expect(isValidInvoiceNumber('C1/2627/00001')).toBe(true);
    expect(isValidInvoiceNumber('INVOICE/2026-27/00001')).toBe(false);
  });
});
