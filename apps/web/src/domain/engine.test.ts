import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { D, gstinCheckChar, sum } from '@erp/gst-rules';
import { sha256 } from '@/lib/sha256';
import * as E from './engine';
import { buildDemoDb, emptyDb } from './seed';
import type { DB } from './types';

const ctx = (db: DB, userId: string): E.Ctx => ({ db, user: db.users.find((u) => u.id === userId)!, now: new Date() });

function tbTotals(db: DB) {
  const tb = E.trialBalance(db);
  return { dr: sum([...tb.values()].map((e) => e.dr)), cr: sum([...tb.values()].map((e) => e.cr)) };
}

describe('sha256', () => {
  it('matches node crypto', () => {
    for (const s of ['', 'abc', 'GENESIS|x|₹ unicode', 'a'.repeat(1000)]) expect(sha256(s)).toBe(createHash('sha256').update(s).digest('hex'));
  });
});

describe('demo seed (built through the real engine)', () => {
  const db = buildDemoDb();

  it('trial balance balances to the paisa', () => {
    const t = tbTotals(db);
    expect(t.dr.toFixed(2)).toBe(t.cr.toFixed(2));
  });

  it('every voucher is balanced', () => {
    for (const v of db.vouchers) expect(sum(v.lines.map((l) => l.dr)).toFixed(2)).toBe(sum(v.lines.map((l) => l.cr)).toFixed(2));
  });

  it('stock ledger value ties to inventory GL', () => {
    for (const acct of ['Inventory – Raw Material', 'Inventory – Finished Goods']) {
      const stock = sum(db.items.filter((i) => E.inventoryAccount(i) === acct).map((i) => E.stockValue(db, i.id)));
      expect(stock.minus(E.accountBalance(db, acct)).abs().lt(1)).toBe(true);
    }
  });

  it('no negative stock anywhere', () => {
    for (const i of db.items) { expect(E.stockQty(db, i.id).gte(0)).toBe(true); expect(E.stockQty(db, i.id, 'QC').gte(0)).toBe(true); }
  });

  it('audit chain verifies, and tampering is detected', () => {
    expect(E.verifyAuditChain(db)).toEqual({ ok: true });
    const t = structuredClone(db);
    t.audit[5].summary = 'edited';
    expect(E.verifyAuditChain(t).ok).toBe(false);
  });

  it('has the expected pending work for the demo', () => {
    expect(db.pos.some((p) => p.status === 'Pending approval' && p.rateFlags.length)).toBe(true);
    expect(db.prs.some((p) => p.status === 'Submitted')).toBe(true);
    expect(db.sos.some((s) => s.status === 'Pending approval')).toBe(true);
    expect(db.grns.some((g) => g.status === 'QC pending')).toBe(true);
    expect(db.invoices.length).toBeGreaterThan(20);
  });
});

describe('rules enforced by the engine', () => {
  it('maker-checker: a manager cannot approve their own PO', () => {
    const db = buildDemoDb();
    const po = db.pos.find((p) => p.status === 'Pending approval')!;
    expect(() => E.decidePO(ctx(db, po.createdBy), po.id, true)).toThrow(/Maker-checker/);
    const other = ['u-mgr', 'u-mgr2'].find((u) => u !== po.createdBy)!;
    E.decidePO(ctx(db, other), po.id, true);
    expect(po.status).toBe('Approved');
  });

  it('permissions: salesperson cannot create POs, counter cannot approve', () => {
    const db = buildDemoDb();
    expect(() => E.createPO(ctx(db, 'u-sales'), { vendorId: 'v-abc', lines: [{ itemId: 'i-mss', qty: '1', rate: '68' }], expectedDate: '2030-01-01' })).toThrow(/not allowed/);
    const so = db.sos.find((s) => s.status === 'Pending approval')!;
    expect(() => E.decideSO(ctx(db, 'u-counter'), so.id, true)).toThrow(/not allowed/);
  });

  it('POS bill: GST split, round-off, payments must match, stock and ledger move', () => {
    const db = buildDemoDb();
    const c = ctx(db, 'u-counter');
    if (!E.openShiftFor(db, 'C1')) E.openShift(c, '1000');
    const before = E.stockQty(db, 'i-brk');
    expect(() => E.finalizeInvoice(c, { customerId: null, lines: [{ itemId: 'i-brk', qty: '3', discountPct: '0' }], payments: [{ mode: 'Cash', amount: '1' }] })).toThrow(/must equal/);
    const inv = E.finalizeInvoice(c, { customerId: null, lines: [{ itemId: 'i-brk', qty: '3', discountPct: '0' }], payments: [{ mode: 'Cash', amount: '513' }] });
    expect(inv).toMatchObject({ taxable: '435.00', cgst: '39.15', sgst: '39.15', igst: '0.00', roundOff: '-0.30', grandTotal: '513.00', status: 'Paid' });
    expect(inv.no.length).toBeLessThanOrEqual(16);
    expect(E.stockQty(db, 'i-brk').toString()).toBe(before.minus(3).toString());
    const t = tbTotals(db);
    expect(t.dr.toFixed(2)).toBe(t.cr.toFixed(2));
  });

  it('discount above limit needs a manager PIN', () => {
    const db = buildDemoDb();
    const c = ctx(db, 'u-counter');
    if (!E.openShiftFor(db, 'C1')) E.openShift(c, '1000');
    const lines = [{ itemId: 'i-brk', qty: '1', discountPct: '20' }];
    const total = E.billPreview(db, null, lines).totals.grandTotal;
    expect(() => E.finalizeInvoice(c, { customerId: null, lines, payments: [{ mode: 'Cash', amount: total }] })).toThrow(/Manager PIN/);
    const inv = E.finalizeInvoice(c, { customerId: null, lines, payments: [{ mode: 'Cash', amount: total }], managerPin: '1234' });
    expect(inv.overrideBy).toBe('u-mgr');
  });

  it('inter-state customer gets IGST', () => {
    const db = buildDemoDb();
    const pv = E.billPreview(db, 'c-gupta', [{ itemId: 'i-brk', qty: '10', discountPct: '0' }]);
    expect(pv.intraState).toBe(false);
    expect(pv.totals.igst).toBe('261.00');
  });

  it('cannot sell more than in stock', () => {
    const db = buildDemoDb();
    const c = ctx(db, 'u-counter');
    if (!E.openShiftFor(db, 'C1')) E.openShift(c, '1000');
    expect(() => E.finalizeInvoice(c, { customerId: null, lines: [{ itemId: 'i-shelf', qty: '9999', discountPct: '0' }], payments: [{ mode: 'Cash', amount: E.billPreview(db, null, [{ itemId: 'i-shelf', qty: '9999', discountPct: '0' }]).totals.grandTotal }] })).toThrow(/Not enough stock/);
  });

  it('procure-to-stock flow posts inventory after QC', () => {
    const db = buildDemoDb();
    const po = E.createPO(ctx(db, 'u-mgr2'), { vendorId: 'v-shree', lines: [{ itemId: 'i-bolt', qty: '1000', rate: '2.5' }], expectedDate: '2030-01-01' });
    expect(po.status).toBe('Approved');
    const g = E.createGRN(ctx(db, 'u-store'), { poId: po.id, lines: [{ itemId: 'i-bolt', qty: '1000' }] });
    const rmBefore = E.accountBalance(db, 'Inventory – Raw Material');
    E.decideQC(ctx(db, 'u-mgr'), g.id, [{ accepted: '950', rejected: '50' }]);
    expect(E.accountBalance(db, 'Inventory – Raw Material').minus(rmBefore).toFixed(2)).toBe('2375.00');
    expect(g.status).toBe('Partially accepted');
  });

  it('period lock rejects postings', () => {
    const db = buildDemoDb();
    db.settings.lockedThrough = '2999-12-31';
    const c = ctx(db, 'u-counter');
    if (!E.openShiftFor(db, 'C1')) E.openShift(c, '1000');
    expect(() => E.finalizeInvoice(c, { customerId: null, lines: [{ itemId: 'i-brk', qty: '1', discountPct: '0' }], payments: [{ mode: 'Cash', amount: E.billPreview(db, null, [{ itemId: 'i-brk', qty: '1', discountPct: '0' }]).totals.grandTotal }] })).toThrow(/locked/);
  });

  it('fresh start has no users at all, and no demo data', () => {
    const db = emptyDb();
    expect(db.users).toHaveLength(0);
    expect(db.items).toHaveLength(0);
    expect(db.company.name).toBe('');
    expect(db.isSample).toBeFalsy();
    expect(db.compliance.length).toBeGreaterThan(0); // statutory config, not demo data
  });

  it('first user is always a Super Admin, and only once', () => {
    const db = emptyDb();
    const sa = E.createFirstSuperAdmin(db, { name: 'Owner', username: 'Owner', password: 'secret123', pin: '4242' }, new Date());
    expect(sa).toMatchObject({ role: 'super_admin', username: 'owner', active: true });
    expect(sa.passwordHash).not.toContain('secret123');
    expect(() => E.createFirstSuperAdmin(db, { name: 'X', username: 'x2', password: 'secret123', pin: '1111' }, new Date())).toThrow(/already exists/);
    expect(E.verifyAuditChain(db).ok).toBe(true);
  });

  it('email addresses work as login IDs', () => {
    const db = emptyDb();
    const sa = E.createFirstSuperAdmin(db, { name: 'Admin', username: 'SuperAdmin@Gmail.com', password: 'Admin@123', pin: '4321' }, new Date());
    expect(sa.username).toBe('superadmin@gmail.com');
    expect(E.authenticate(db, 'superadmin@gmail.com', 'Admin@123', new Date()).id).toBe(sa.id);
    for (const ok of ['ravi', 'ravi.k_2', 'a.b+c@x.co.in']) expect(E.isValidLoginId(ok)).toBe(true);
    for (const bad of ['ab', 'user@', '@gmail.com', 'a@b', 'has space', 'x@y..com']) expect(E.isValidLoginId(bad)).toBe(false);
  });

  it('sign-in checks password and locks after 5 failures', () => {
    const db = emptyDb();
    E.createFirstSuperAdmin(db, { name: 'Owner', username: 'owner', password: 'secret123', pin: '4242' }, new Date());
    expect(E.authenticate(db, 'OWNER', 'secret123', new Date()).role).toBe('super_admin');
    for (let i = 0; i < 4; i++) expect(() => E.authenticate(db, 'owner', 'wrong', new Date())).toThrow(/attempt/);
    expect(() => E.authenticate(db, 'owner', 'wrong', new Date())).toThrow(/locked/);
    expect(() => E.authenticate(db, 'owner', 'secret123', new Date())).toThrow(/Try again after/);
    expect(E.authenticate(db, 'owner', 'secret123', new Date(Date.now() + 16 * 60000)).username).toBe('owner');
    expect(() => E.authenticate(db, 'nobody', 'x', new Date())).toThrow(/wrong/);
  });

  it('Super Admin creates employees; role limits are enforced', () => {
    const db = emptyDb();
    const sa = E.createFirstSuperAdmin(db, { name: 'Owner', username: 'owner', password: 'secret123', pin: '4242' }, new Date());
    const asSa: E.Ctx = { db, user: sa, now: new Date() };
    const admin = E.createUser(asSa, { name: 'Anita', username: 'anita', role: 'admin', title: '', password: 'pass1234', pin: '1001' });
    const asAdmin: E.Ctx = { db, user: admin, now: new Date() };
    expect(() => E.createUser(asAdmin, { name: 'X', username: 'x1', role: 'super_admin', title: '', password: 'pass1234', pin: '1002' })).toThrow(/Only a Super Admin/);
    const clerk = E.createUser(asAdmin, { name: 'Raju', username: 'raju', role: 'counter', title: '', password: 'pass1234', pin: '1003' });
    expect(() => E.createUser(asAdmin, { name: 'Dup', username: 'RAJU', role: 'counter', title: '', password: 'pass1234', pin: '1004' })).toThrow(/taken/);
    expect(() => E.createUser(asAdmin, { name: 'Short', username: 'short', role: 'counter', title: '', password: 'abc', pin: '1005' })).toThrow(/8 characters/);
    expect(() => E.createUser({ db, user: clerk, now: new Date() }, { name: 'Y', username: 'yy1', role: 'counter', title: '', password: 'pass1234', pin: '1006' })).toThrow(/not allowed/);
    expect(() => E.setUserActive(asSa, sa.id, false)).toThrow(/own account/);
    expect(() => E.updateUser(asSa, sa.id, { role: 'admin' })).toThrow(/only Super Admin/);
    E.setUserActive(asAdmin, clerk.id, false);
    expect(() => E.authenticate(db, 'raju', 'pass1234', new Date())).toThrow(/deactivated/);
    E.resetUserPassword(asSa, admin.id, 'newpass99');
    expect(E.authenticate(db, 'anita', 'newpass99', new Date()).id).toBe(admin.id);
  });

  it('fresh company setup validates GSTIN; the creator is the Super Admin', () => {
    const db = emptyDb();
    const sa = E.createFirstSuperAdmin(db, { name: 'Owner', username: 'owner', password: 'secret123', pin: '4242' }, new Date());
    const c: E.Ctx = { db, user: sa, now: new Date() };
    expect(() => E.updateCompany(c, { name: 'X', gstin: '27AAPFU0939F1ZA' })).toThrow(/Check digit/);
    const g = `24AAPFU0939F1Z${gstinCheckChar('24AAPFU0939F1Z')}`;
    E.updateCompany(c, { name: 'Shree Ganesh Engg', gstin: g.toLowerCase() });
    expect(db.company).toMatchObject({ name: 'Shree Ganesh Engg', gstin: g, stateCode: '24', pan: 'AAPFU0939F' });
    E.createItem(c, { code: 'X1', name: 'Widget', type: 'FG', hsn: '7326', gstRate: '18', uom: 'pcs', reorderLevel: '0', stdCost: '10', salePrice: '20', barcode: '', batchTracked: false });
    E.openingStock(c, db.items[0].id, '5', '10');
    expect(E.stockQty(db, db.items[0].id).toString()).toBe('5');
  });

  it('GSTIN is optional: unregistered company needs a state, sells without GST (Bill of Supply)', () => {
    const db = emptyDb();
    const sa = E.createFirstSuperAdmin(db, { name: 'Owner', username: 'owner', password: 'secret123', pin: '4242' }, new Date());
    const c: E.Ctx = { db, user: sa, now: new Date() };
    expect(() => E.updateCompany(c, { name: 'Small Works', gstin: '' })).toThrow(/state/);
    expect(() => E.updateCompany(c, { name: 'Small Works', gstin: '33ABCDE1234F1Z5' })).toThrow(/Leave it blank/);
    E.updateCompany(c, { name: 'Small Works', gstin: '', stateCode: '33' });
    expect(db.company).toMatchObject({ name: 'Small Works', gstin: '', stateCode: '33' });
    expect(E.isGstRegistered(db)).toBe(false);
    E.createItem(c, { code: 'B1', name: 'Bracket', type: 'FG', hsn: '7326', gstRate: '18', uom: 'pcs', reorderLevel: '0', stdCost: '50', salePrice: '100', barcode: '', batchTracked: false });
    E.openingStock(c, db.items[0].id, '10', '50');
    E.openShift(c, '0');
    const inv = E.finalizeInvoice(c, { customerId: null, lines: [{ itemId: db.items[0].id, qty: '2', discountPct: '0' }], payments: [{ mode: 'Cash', amount: '200' }] });
    expect(inv).toMatchObject({ docType: 'Bill of supply', taxable: '200.00', cgst: '0.00', sgst: '0.00', igst: '0.00', grandTotal: '200.00' });
    const t = tbTotals(db);
    expect(t.dr.toFixed(2)).toBe(t.cr.toFixed(2));
    // Registering later: allowed, and new sales are Tax Invoices
    const g = `33AAPFU0939F1Z${gstinCheckChar('33AAPFU0939F1Z')}`;
    E.updateCompany(c, { gstin: g });
    expect(E.billPreview(db, null, [{ itemId: db.items[0].id, qty: '1', discountPct: '0' }]).totals.tax).toBe('18.00');
    expect(() => E.updateCompany(c, { gstin: '' })).toThrow(/cannot be removed/);
  });

  it('sample data accounts can sign in with the sample password', () => {
    const db = buildDemoDb();
    expect(db.isSample).toBe(true);
    expect(E.authenticate(db, 'asha', 'demo1234', new Date()).role).toBe('super_admin');
  });

  it('D helper sanity', () => expect(D('0.1').plus('0.2').toString()).toBe('0.3'));
});
