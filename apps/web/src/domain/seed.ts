/**
 * DEMO DATA ONLY. Used when the app runs in local demo mode (no API server).
 * The history is produced by calling the real engine actions, so ledger, stock and audit chain are consistent.
 */
import { gstinCheckChar } from '@erp/gst-rules';
import * as E from './engine';
import type { DB, User } from './types';

const gstin = (body14: string) => body14 + gstinCheckChar(body14);

export const SAMPLE_PASSWORD = 'demo1234';

/** Sample-data staff only. A fresh company has no users until its Super Admin is created. */
function sampleUsers(now: string): User[] {
  const rows: [string, string, string, User['role'], string, string][] = [
    ['u-sa', 'Asha Rao', 'asha', 'super_admin', '9999', 'Super Admin'],
    ['u-admin', 'Vikram Mehta', 'vikram', 'admin', '1111', 'Admin · Accounts'],
    ['u-mgr', 'Ravi Kulkarni', 'ravi', 'manager', '1234', 'Plant Manager'],
    ['u-mgr2', 'Neha Joshi', 'neha', 'manager', '4321', 'Purchase Manager'],
    ['u-store', 'Suresh Patil', 'suresh', 'manager', '5555', 'Store keeper (Manager scope bundle)'],
    ['u-op', 'Kiran Pawar', 'kiran', 'manager', '7777', 'Shop-floor operator (kiosk bundle)'],
    ['u-sales', 'Priya Sharma', 'priya', 'salesperson', '3333', 'Salesperson'],
    ['u-counter', 'Imran Shaikh', 'imran', 'counter', '2468', 'Billing Counter'],
  ];
  return rows.map(([id, name, username, role, pin, title]) => {
    const salt = `sample-${id}`;
    return { id, name, username, role, pin, title, salt, passwordHash: E.hashPassword(SAMPLE_PASSWORD, salt), active: true, failedLogins: 0, createdAt: now };
  });
}

const DEMO_COMPANY = {
  name: 'Demo Manufacturing Co.', gstin: gstin('27AABCD1234E1Z'), stateCode: '27', pan: 'AABCD1234E',
  address: 'Plot 14, MIDC Bhosari, Pune, Maharashtra 411026', plant: 'Pune Plant', warehouse: 'Main Store', counter: 'C1',
};

/** Statutory seed rules. These are configuration, not demo data, so a fresh company gets them too. */
export function complianceSeed(createdAt: string): DB['compliance'] {
  return [
    ['einv_aato', 'E-invoicing applicability (AATO)', '> ₹5 crore in any FY from 2017-18', '2023-08-01', 'https://einvoice1.gst.gov.in'],
    ['irp_30day', 'IRP 30-day reporting limit', 'AATO ≥ ₹10 crore; documents older than 30 days rejected', '2025-04-01', 'https://www.gst.gov.in/newsandupdates'],
    ['ewb_threshold', 'e-Way Bill consignment value', '> ₹50,000', '2018-04-01', 'https://ewaybillgst.gov.in'],
    ['irn_cancel_hours', 'IRN cancellation window', '24 hours', '2020-10-01', 'https://einvoice1.gst.gov.in'],
    ['itc04_freq', 'ITC-04 frequency', 'Half-yearly if AATO > ₹5 crore, else yearly', '2021-10-01', 'https://www.gst.gov.in'],
    ['jobwork_return', 'Job-work return window', 'Inputs 1 year; capital goods 3 years', '2017-07-01', 'https://cbic-gst.gov.in (CGST Act s.143)'],
    ['inv_no_len', 'Invoice number length', '≤ 16 characters, unique per FY', '2017-07-01', 'https://cbic-gst.gov.in (CGST Rule 46)'],
    ['b2cl_threshold', 'B2CL: inter-state B2C invoice value above (₹)', '100000', '2024-08-01', 'https://www.gst.gov.in (GSTR-1 advisory)'],
  ].map(([key, label, value, effectiveFrom, source]) => ({ id: `cr-${key}`, key, label, value, effectiveFrom, source, verified: false, createdBy: 'system', createdAt }));
}

/** A fresh start: no users, no masters, no transactions, blank company profile. */
export function emptyDb(): DB {
  return {
    schemaVersion: 1,
    company: { name: '', gstin: '', stateCode: '', pan: '', address: '', plant: 'Main Plant', warehouse: 'Main Store', counter: 'C1' },
    users: [],
    items: [], parties: [], boms: [], prs: [], pos: [], grns: [], movements: [], wos: [], leads: [], sos: [],
    invoices: [], shifts: [], vouchers: [], audit: [], outbox: [], compliance: complianceSeed(new Date().toISOString()), gstSignoffs: [], series: {},
    settings: {
      poApprovalLimit: '25000', prAutoApproveLimit: '10000', rateAnomalyPct: '5', overReceiptTolerancePct: '5',
      discountLimitPct: { counter: '5', salesperson: '10', manager: '25', admin: '40', super_admin: '40' },
      lockedThrough: null,
    },
  };
}

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

export function buildDemoDb(nowArg = new Date()): DB {
  const db = emptyDb();
  db.users = sampleUsers(new Date(nowArg.getTime() - 31 * 86400000).toISOString());
  const now = nowArg.getTime();
  const user = (id: string) => db.users.find((u) => u.id === id)!;
  /** time at `days` from today, at IST hh:mm, never in the future */
  const at = (days: number, hh = 10, mm = 0) => {
    const ist = new Date(now + 5.5 * 3600000);
    const base = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, hh, mm) - 5.5 * 3600000;
    return new Date(days > 0 ? base : Math.min(base, now - 60000));
  };
  const as = (uid: string, when: Date): E.Ctx => ({ db, user: user(uid), now: when });

  db.items = [
    { id: 'i-mss', code: 'RM-MSS-2', name: 'MS Sheet 2mm', type: 'RM', hsn: '7208', gstRate: '18', uom: 'kg', reorderLevel: '200', stdCost: '68', salePrice: '82', barcode: '8901000000011', batchTracked: true, aliases: ['steel', 'ms sheet', 'sheet'] },
    { id: 'i-msr', code: 'RM-MSR-12', name: 'MS Rod 12mm', type: 'RM', hsn: '7214', gstRate: '18', uom: 'kg', reorderLevel: '200', stdCost: '58', salePrice: '72', barcode: '8901000000028', batchTracked: true, aliases: ['steel', 'rod', 'ms rod'] },
    { id: 'i-ss', code: 'RM-SS304', name: 'SS 304 Sheet 1.5mm', type: 'RM', hsn: '7219', gstRate: '18', uom: 'kg', reorderLevel: '50', stdCost: '210', salePrice: '250', barcode: '8901000000035', batchTracked: true, aliases: ['steel', 'ss', 'stainless'] },
    { id: 'i-bolt', code: 'RM-BOLT-M8', name: 'Hex Bolt M8 × 25', type: 'RM', hsn: '7318', gstRate: '18', uom: 'pcs', reorderLevel: '1500', stdCost: '2.4', salePrice: '4', barcode: '8901000000042', batchTracked: false, aliases: ['bolt', 'm8'] },
    { id: 'i-primer', code: 'CON-PRM-RO', name: 'Red Oxide Primer', type: 'CONSUMABLE', hsn: '3208', gstRate: '18', uom: 'ltr', reorderLevel: '50', stdCost: '180', salePrice: '230', barcode: '8901000000059', batchTracked: true, aliases: ['primer', 'paint'] },
    { id: 'i-box', code: 'CON-BOX-L', name: 'Corrugated Box (L)', type: 'CONSUMABLE', hsn: '4819', gstRate: '5', uom: 'pcs', reorderLevel: '40', stdCost: '18', salePrice: '25', barcode: '8901000000066', batchTracked: false, aliases: ['box', 'carton'] },
    { id: 'i-brk', code: 'FG-BRK-A', name: 'Bracket A (Wall mount)', type: 'FG', hsn: '7326', gstRate: '18', uom: 'pcs', reorderLevel: '150', stdCost: '92', salePrice: '145', barcode: '8901000000073', batchTracked: false, aliases: ['bracket'] },
    { id: 'i-shelf', code: 'FG-SHF-5', name: 'Steel Shelf Unit (5 tier)', type: 'FG', hsn: '9403', gstRate: '18', uom: 'pcs', reorderLevel: '10', stdCost: '2150', salePrice: '3200', barcode: '8901000000080', batchTracked: false, aliases: ['shelf', 'rack'] },
  ];
  db.boms = [
    { itemId: 'i-brk', version: 1, lines: [{ itemId: 'i-mss', qty: '0.8' }, { itemId: 'i-bolt', qty: '2' }, { itemId: 'i-primer', qty: '0.02' }] },
    { itemId: 'i-shelf', version: 1, lines: [{ itemId: 'i-mss', qty: '12' }, { itemId: 'i-msr', qty: '6' }, { itemId: 'i-bolt', qty: '24' }, { itemId: 'i-primer', qty: '0.5' }, { itemId: 'i-box', qty: '1' }] },
  ];
  db.parties = [
    { id: 'v-abc', kind: 'vendor', name: 'ABC Metals Pvt Ltd', gstin: gstin('24AACCA4321K1Z'), stateCode: '24', city: 'Ahmedabad', phone: '+91 98250 11223', email: 'sales@abcmetals.example', whatsappOptIn: true, leadTimeDays: 5, msme: false },
    { id: 'v-shree', kind: 'vendor', name: 'Shree Fasteners', gstin: gstin('27AAKFS5566L1Z'), stateCode: '27', city: 'Pune', phone: '+91 98220 33445', email: 'orders@shreefasteners.example', whatsappOptIn: true, leadTimeDays: 2, msme: true },
    { id: 'v-deccan', kind: 'vendor', name: 'Deccan Paints & Coatings', gstin: gstin('29AADCD7788M1Z'), stateCode: '29', city: 'Bengaluru', phone: '+91 99000 55667', email: 'supply@deccanpaints.example', whatsappOptIn: false, leadTimeDays: 7, msme: true },
    { id: 'v-pack', kind: 'vendor', name: 'Pune Packaging Works', gstin: gstin('27AAHFP9900N1Z'), stateCode: '27', city: 'Pune', phone: '+91 97300 77889', whatsappOptIn: true, leadTimeDays: 3, msme: true },
    { id: 'c-sharma', kind: 'customer', name: 'Sharma Traders', gstin: gstin('27AAPFS1122P1Z'), stateCode: '27', city: 'Mumbai', phone: '+91 98200 12345', email: 'accounts@sharmatraders.example', whatsappOptIn: true, creditLimit: '100000', creditDays: 30, salespersonId: 'u-sales' },
    { id: 'c-gupta', kind: 'customer', name: 'Gupta Engineering Works', gstin: gstin('07AAGFG3344Q1Z'), stateCode: '07', city: 'New Delhi', phone: '+91 98110 23456', email: 'purchase@guptaeng.example', whatsappOptIn: true, creditLimit: '300000', creditDays: 45, salespersonId: 'u-sales' },
    { id: 'c-nair', kind: 'customer', name: 'Nair Interiors', gstin: gstin('32AAFFN5566R1Z'), stateCode: '32', city: 'Kochi', phone: '+91 94470 34567', whatsappOptIn: false, creditLimit: '50000', creditDays: 15, salespersonId: 'u-sales' },
    { id: 'c-retail', kind: 'customer', name: 'Patil Hardware (unregistered)', stateCode: '27', city: 'Pune', phone: '+91 90110 45678', whatsappOptIn: true, creditLimit: '20000', creditDays: 7 },
  ];
  db.company = { ...DEMO_COMPANY };
  db.isSample = true;
  db.compliance = complianceSeed(at(-30, 9).toISOString());

  // ── Opening balances (day -30)
  const adm = as('u-admin', at(-30, 9));
  E.openingCash(adm, 'Cash', '250000');
  E.openingCash(adm, 'Bank', '1500000');
  ([['i-mss', '420', '66'], ['i-msr', '160', '58'], ['i-bolt', '3000', '2.4'], ['i-primer', '40', '180'], ['i-box', '120', '18'], ['i-brk', '260', '92'], ['i-shelf', '18', '2150']] as const)
    .forEach(([id, q, r]) => E.openingStock(adm, id, q, r));

  // ── Procurement history
  const po1 = E.createPO(as('u-mgr', at(-25, 11)), { vendorId: 'v-abc', lines: [{ itemId: 'i-mss', qty: '500', rate: '68' }], expectedDate: at(-20).toISOString().slice(0, 10) });
  E.decidePO(as('u-mgr2', at(-25, 15)), po1.id, true, 'Rate as per contract');
  E.sendPO(as('u-mgr2', at(-25, 15, 5)), po1.id);
  E.vendorConfirmPO(as('u-mgr2', at(-24, 10)), po1.id);
  const g1 = E.createGRN(as('u-store', at(-20, 12)), { poId: po1.id, lines: [{ itemId: 'i-mss', qty: '500', lot: 'ABC-2411-07' }] });
  E.decideQC(as('u-mgr', at(-20, 16)), g1.id, [{ accepted: '490', rejected: '10' }]);

  const po2 = E.createPO(as('u-mgr2', at(-15, 11)), { vendorId: 'v-abc', lines: [{ itemId: 'i-msr', qty: '200', rate: '58' }], expectedDate: at(-10).toISOString().slice(0, 10) });
  E.sendPO(as('u-mgr2', at(-15, 11, 10)), po2.id);
  const g2 = E.createGRN(as('u-store', at(-11, 12)), { poId: po2.id, lines: [{ itemId: 'i-msr', qty: '200', lot: 'ABC-2411-19' }] });
  E.decideQC(as('u-mgr', at(-11, 15)), g2.id, [{ accepted: '200', rejected: '0' }]);

  const po3 = E.createPO(as('u-mgr2', at(-6, 10)), { vendorId: 'v-shree', lines: [{ itemId: 'i-bolt', qty: '5000', rate: '2.5' }], expectedDate: at(-3).toISOString().slice(0, 10) });
  E.sendPO(as('u-mgr2', at(-6, 10, 5)), po3.id);
  const g3 = E.createGRN(as('u-store', at(-3, 11)), { poId: po3.id, lines: [{ itemId: 'i-bolt', qty: '3000' }] });
  // left in QC pending for the QC queue

  const pr1 = E.createPR(as('u-store', at(-2, 10)), { lines: [{ itemId: 'i-ss', qty: '100' }], reason: 'Stock out — needed for Nair Interiors enquiry' });
  void pr1;
  E.createPO(as('u-store', at(-1, 11)), { vendorId: 'v-abc', lines: [{ itemId: 'i-msr', qty: '400', rate: '64' }], expectedDate: at(4).toISOString().slice(0, 10) });
  E.createPO(as('u-mgr2', at(-1, 12)), { vendorId: 'v-deccan', lines: [{ itemId: 'i-primer', qty: '60', rate: '182' }], expectedDate: at(6).toISOString().slice(0, 10), submit: false });
  void g3;

  // ── Production
  const wo1 = E.createWO(as('u-mgr', at(-11, 9)), { itemId: 'i-brk', qty: '300', dueDate: at(-8).toISOString().slice(0, 10) });
  E.releaseWO(as('u-mgr', at(-11, 9, 30)), wo1.id);
  E.startWO(as('u-op', at(-10, 9)), wo1.id);
  E.pauseWO(as('u-op', at(-10, 11)), wo1.id, 'Tea break');
  E.startWO(as('u-op', at(-10, 11, 15)), wo1.id);
  E.reportProduction(as('u-op', at(-10, 15)), wo1.id, { good: '240', rejected: '8', reason: 'Crack' });
  E.reportProduction(as('u-op', at(-9, 12)), wo1.id, { good: '50' });
  E.completeWO(as('u-op', at(-9, 13)), wo1.id);
  E.closeWO(as('u-mgr', at(-8, 10)), wo1.id);

  const wo2 = E.createWO(as('u-mgr', at(-2, 9)), { itemId: 'i-shelf', qty: '10', dueDate: at(2).toISOString().slice(0, 10) });
  E.releaseWO(as('u-mgr', at(-2, 9, 30)), wo2.id);
  E.startWO(as('u-op', at(-1, 9)), wo2.id);
  E.reportProduction(as('u-op', at(-1, 14)), wo2.id, { good: '4' });
  E.pauseWO(as('u-op', at(-1, 17)), wo2.id, 'Shift end');
  E.createWO(as('u-mgr', at(-1, 16)), { itemId: 'i-brk', qty: '400', dueDate: at(5).toISOString().slice(0, 10) });

  // ── CRM
  ([
    ['Anil Deshmukh', 'Deshmukh Fabricators', '+91 98221 11111', '180000', 'New', 1, 'IndiaMART'],
    ['Meera Iyer', 'Iyer Storage Solutions', '+91 98450 22222', '420000', 'Contacted', 0, 'Referral'],
    ['Rohit Bansal', 'Bansal Retail Chain', '+91 98100 33333', '950000', 'Quoted', -1, 'Trade fair'],
    ['Farah Khan', 'Khan Warehousing', '+91 98330 44444', '260000', 'Quoted', 2, 'Website'],
    ['Sanjay Gupta', 'Gupta Engineering Works', '+91 98110 23456', '310000', 'Won', 7, 'Existing customer'],
    ['Deepa Nair', 'Nair Interiors', '+91 94470 34567', '75000', 'Lost', 0, 'WhatsApp'],
  ] as const).forEach(([name, company, phone, value, stage, fu, source], i) => {
    const l = E.createLead(as('u-sales', at(-20 + i * 2, 11)), { name, company, phone, value, nextFollowUp: at(fu).toISOString().slice(0, 10), source });
    if (stage !== 'New') E.moveLead(as('u-sales', at(-19 + i * 2, 11)), l.id, stage);
  });

  const so1 = E.createSO(as('u-sales', at(-8, 12)), { customerId: 'c-gupta', lines: [{ itemId: 'i-brk', qty: '100', discountPct: '5' }, { itemId: 'i-shelf', qty: '2', discountPct: '0' }] });
  E.invoiceFromSO(as('u-admin', at(-7, 11)), so1.id);
  E.recordReceipt(as('u-admin', at(-3, 12)), db.invoices[db.invoices.length - 1].id, '10000', 'Bank', 'NEFT-UTR-77812');
  E.createSO(as('u-sales', at(-1, 15)), { customerId: 'c-sharma', lines: [{ itemId: 'i-shelf', qty: '5', discountPct: '12' }] });
  E.createSO(as('u-sales', at(0, 10)), { customerId: 'c-nair', lines: [{ itemId: 'i-brk', qty: '40', discountPct: '0' }] });

  // ── Counter sales: one shift per day for the last 13 days plus today
  const r = rng(42);
  for (let d = -13; d <= 0; d++) {
    const open = as('u-counter', at(d, 9, 30));
    if (d === 0 && now - open.now.getTime() < 30 * 60000) break;
    E.openShift(open, '5000');
    const bills = 2 + Math.floor(r() * 3);
    for (let b = 0; b < bills; b++) {
      const t = at(d, 10 + b * 2, Math.floor(r() * 50));
      if (t.getTime() >= now - 60000) break;
      const lines = [{ itemId: 'i-brk', qty: String(2 + Math.floor(r() * 9)), discountPct: '0' }];
      if (r() > 0.6) lines.push({ itemId: 'i-bolt', qty: String(50 + Math.floor(r() * 4) * 25), discountPct: '0' });
      if (r() > 0.8) lines.push({ itemId: 'i-shelf', qty: '1', discountPct: r() > 0.5 ? '3' : '0' });
      const custId = r() > 0.75 ? 'c-sharma' : null;
      const pv = E.billPreview(db, custId, lines);
      const total = pv.totals.grandTotal;
      const upi = r() > 0.5;
      E.finalizeInvoice(as('u-counter', t), { customerId: custId, lines, payments: [upi ? { mode: 'UPI', amount: total, ref: `UPI${Math.floor(r() * 1e10)}` } : { mode: 'Cash', amount: total }] });
    }
    if (d < 0) {
      const shift = E.openShiftFor(db, 'C1')!;
      const expected = E.shiftCashExpected(db, shift);
      const counted = d === -4 ? expected.minus(50).toString() : expected.toString();
      E.closeShift(as('u-counter', at(d, 19)), counted);
      if (d === -4) E.approveShiftVariance(as('u-mgr', at(d, 19, 30)), shift.id);
    }
  }

  return db;
}
