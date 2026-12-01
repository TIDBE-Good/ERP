/**
 * Local domain engine. It plays the role the NestJS API will play later:
 * every action checks permissions, enforces the document state machine,
 * writes a hash-chained audit entry and an outbox event, and posts balanced vouchers.
 * Finalized invoices, posted vouchers, stock movements and audit entries are never edited or deleted.
 */
import * as gstRules from '@erp/gst-rules';
import { D, computeInvoice, computeLine, financialYear, placeOfSupply, r2, sum, isValidInvoiceNumber } from '@erp/gst-rules';
import { can, PermissionError, type Permission, type Role } from '@/lib/rbac';
import { sha256 } from '@/lib/sha256';
import type {
  DB, GRN, HistoryEntry, Invoice, InvoiceLine, Item, Lead, LeadStage, Location, MessageLog, Movement, MovementType,
  Payment, PaymentMode, PO, PR, SO, Shift, User, Voucher, VoucherLine, WO,
} from './types';

export interface Ctx { db: DB; user: User; now: Date }

export class DomainError extends Error {}

const uid = (): string => (typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const iso = (c: Ctx) => c.now.toISOString();

// ───────────────────────── platform helpers ─────────────────────────

export function assertCan(c: Ctx, p: Permission) {
  if (!can(c.user.role as Role, p)) throw new PermissionError(p, c.user.role);
}

function nextNo(c: Ctx, prefix: string, pad = 4): string {
  const fy = financialYear(c.now);
  const key = `${prefix}/${fy}`;
  const n = (c.db.series[key] ?? 0) + 1;
  c.db.series[key] = n;
  return `${prefix}/${fy}/${String(n).padStart(pad, '0')}`;
}

export function auditHash(e: Omit<import('./types').AuditEntry, 'hash'>): string {
  return sha256([e.seq, e.at, e.userId, e.action, e.entity, e.entityId, e.summary, e.prevHash].join('|'));
}

function audit(c: Ctx, action: string, entity: string, entityId: string, summary: string) {
  const prev = c.db.audit[c.db.audit.length - 1];
  const base = { seq: (prev?.seq ?? 0) + 1, at: iso(c), userId: c.user.id, action, entity, entityId, summary, prevHash: prev?.hash ?? 'GENESIS' };
  c.db.audit.push({ ...base, hash: auditHash(base) });
}

export function verifyAuditChain(db: DB): { ok: boolean; brokenAt?: number } {
  let prevHash = 'GENESIS';
  for (const e of db.audit) {
    const { hash, ...base } = e;
    if (e.prevHash !== prevHash || auditHash(base) !== hash) return { ok: false, brokenAt: e.seq };
    prevHash = hash;
  }
  return { ok: true };
}

function emit(c: Ctx, type: string, aggregate: string, aggregateId: string, payload: Record<string, unknown>, consumers: string[] = []) {
  c.db.outbox.push({ id: uid(), at: iso(c), type, aggregate, aggregateId, payload, status: 'Processed (local)', consumers });
}

function hist(c: Ctx, action: string, note?: string): HistoryEntry {
  return { at: iso(c), by: c.user.id, action, note };
}

function post(c: Ctx, v: Omit<Voucher, 'id' | 'no' | 'date'>) {
  const lines = v.lines.filter((l) => !D(l.dr).isZero() || !D(l.cr).isZero()).map((l) => ({ ...l, dr: r2(l.dr), cr: r2(l.cr) }));
  const dr = sum(lines.map((l) => l.dr));
  const cr = sum(lines.map((l) => l.cr));
  if (!dr.equals(cr)) throw new DomainError(`Voucher not balanced (Dr ${dr.toFixed(2)} ≠ Cr ${cr.toFixed(2)}) — nothing was posted.`);
  const day = iso(c).slice(0, 10);
  const lock = c.db.settings.lockedThrough;
  if (lock && day <= lock) throw new DomainError(`Period is locked through ${lock}. Posting rejected.`);
  if (!lines.length) return;
  c.db.vouchers.push({ id: uid(), no: nextNo(c, 'JV', 5), date: iso(c), ...v, lines });
}

const message = (c: Ctx, channel: MessageLog['channel'], to: string): MessageLog => ({ channel, to, status: 'Queued (mock — no provider connected)', at: iso(c), mock: true });

// ───────────────────────── lookups ─────────────────────────

export const findItem = (db: DB, id: string) => db.items.find((i) => i.id === id);
export const findParty = (db: DB, id: string | null | undefined) => db.parties.find((p) => p.id === id);
export const userName = (db: DB, id: string) => db.users.find((u) => u.id === id)?.name ?? 'System';

function mustItem(db: DB, id: string): Item {
  const it = findItem(db, id);
  if (!it) throw new DomainError('Item not found');
  return it;
}

export function inventoryAccount(item: Item) {
  return item.type === 'FG' || item.type === 'SFG' ? 'Inventory – Finished Goods' : 'Inventory – Raw Material';
}

// ───────────────────────── stock ─────────────────────────

export function stockQty(db: DB, itemId: string, loc: Location = 'MAIN') {
  return sum(db.movements.filter((m) => m.itemId === itemId && m.location === loc).map((m) => m.qty));
}

/** Weighted-average cost of MAIN stock. Outbound movements are recorded at the average, so it stays exact. */
export function avgCost(db: DB, itemId: string) {
  const ms = db.movements.filter((m) => m.itemId === itemId && m.location === 'MAIN');
  const q = sum(ms.map((m) => m.qty));
  const v = sum(ms.map((m) => D(m.qty).times(m.rate)));
  if (q.lte(0)) return D(findItem(db, itemId)?.stdCost ?? 0);
  return v.dividedBy(q).toDecimalPlaces(2);
}

export function stockValue(db: DB, itemId: string) {
  return sum(db.movements.filter((m) => m.itemId === itemId && m.location === 'MAIN').map((m) => D(m.qty).times(m.rate)));
}

export function reservedQty(db: DB, itemId: string) {
  return sum(db.sos.filter((s) => s.status === 'Confirmed').flatMap((s) => s.lines.filter((l) => l.itemId === itemId).map((l) => l.qty)));
}

export function availableQty(db: DB, itemId: string) {
  return stockQty(db, itemId).minus(reservedQty(db, itemId));
}

function move(c: Ctx, m: { itemId: string; location: Location; qty: string; rate: string; type: MovementType; ref: string; refId: string }) {
  const after = stockQty(c.db, m.itemId, m.location).plus(m.qty);
  if (after.isNegative()) {
    const it = mustItem(c.db, m.itemId);
    emit(c, 'anomaly.detected', 'item', it.id, { kind: 'negative_stock_attempt', item: it.code, location: m.location });
    throw new DomainError(`Not enough stock of ${it.name}: only ${stockQty(c.db, m.itemId, m.location).toString()} ${it.uom} available.`);
  }
  const seq = (c.db.movements[c.db.movements.length - 1]?.seq ?? 0) + 1;
  const mv: Movement = { id: uid(), seq, at: iso(c), by: c.user.id, ...m, qty: D(m.qty).toString(), rate: D(m.rate).toDecimalPlaces(4).toString() };
  c.db.movements.push(mv);
  return mv;
}

export function openingStock(c: Ctx, itemId: string, qty: string, rate: string) {
  assertCan(c, 'settings.manage');
  const it = mustItem(c.db, itemId);
  move(c, { itemId, location: 'MAIN', qty, rate, type: 'OPENING', ref: 'Opening stock', refId: '' });
  const val = D(qty).times(rate);
  post(c, { type: 'Opening', narration: `Opening stock ${it.name}`, ref: it.code, lines: [
    { account: inventoryAccount(it), dr: val.toString(), cr: '0' }, { account: 'Opening Balance Equity', dr: '0', cr: val.toString() }] });
  audit(c, 'stock.opening', 'item', itemId, `Opening stock ${qty} ${it.uom} @ ${rate}`);
}

export function openingCash(c: Ctx, account: 'Cash' | 'Bank', amount: string) {
  assertCan(c, 'settings.manage');
  post(c, { type: 'Opening', narration: `Opening ${account} balance`, ref: account, lines: [
    { account, dr: amount, cr: '0' }, { account: 'Opening Balance Equity', dr: '0', cr: amount }] });
  audit(c, 'ledger.opening', 'account', account, `Opening ${account} ${amount}`);
}

// ───────────────────────── procurement ─────────────────────────

export function createPR(c: Ctx, a: { lines: { itemId: string; qty: string }[]; reason: string; submit?: boolean }): PR {
  assertCan(c, 'pr.create');
  const lines = a.lines.filter((l) => D(l.qty).gt(0));
  if (!lines.length) throw new DomainError('Add at least one item with a quantity above zero.');
  const est = sum(lines.map((l) => D(l.qty).times(mustItem(c.db, l.itemId).stdCost)));
  const pr: PR = { id: uid(), no: nextNo(c, 'PR'), status: 'Draft', lines, reason: a.reason, estValue: r2(est),
    createdBy: c.user.id, createdAt: iso(c), history: [hist(c, 'Created')] };
  c.db.prs.push(pr);
  audit(c, 'pr.created', 'pr', pr.id, `${pr.no} created (${lines.length} items, est. ${pr.estValue})`);
  emit(c, 'pr.created', 'pr', pr.id, { no: pr.no });
  if (a.submit !== false) submitPR(c, pr.id);
  return pr;
}

export function submitPR(c: Ctx, id: string) {
  const pr = c.db.prs.find((p) => p.id === id);
  if (!pr || pr.status !== 'Draft') throw new DomainError('Only a draft request can be submitted.');
  pr.status = 'Submitted';
  pr.history.push(hist(c, 'Submitted'));
  if (D(pr.estValue).lte(c.db.settings.prAutoApproveLimit)) {
    pr.status = 'Approved';
    pr.history.push(hist(c, 'Auto-approved', `Below plant limit ₹${c.db.settings.prAutoApproveLimit}`));
    emit(c, 'pr.approved', 'pr', pr.id, { no: pr.no, auto: true });
  }
  audit(c, 'pr.submitted', 'pr', pr.id, `${pr.no} → ${pr.status}`);
}

export function decidePR(c: Ctx, id: string, approve: boolean, note?: string) {
  assertCan(c, 'pr.approve');
  const pr = c.db.prs.find((p) => p.id === id);
  if (!pr || pr.status !== 'Submitted') throw new DomainError('This request is not waiting for approval.');
  if (pr.createdBy === c.user.id) throw new DomainError('Maker-checker: you cannot approve a request you created.');
  pr.status = approve ? 'Approved' : 'Rejected';
  pr.history.push(hist(c, approve ? 'Approved' : 'Rejected', note));
  audit(c, approve ? 'pr.approved' : 'pr.rejected', 'pr', pr.id, `${pr.no} ${pr.status}${note ? ` — ${note}` : ''}`);
  emit(c, approve ? 'pr.approved' : 'pr.rejected', 'pr', pr.id, { no: pr.no });
}

/** Default rate: last PO rate for this vendor+item, else the item's standard cost. */
export function defaultRate(db: DB, vendorId: string, itemId: string): string {
  const last = [...db.pos].reverse().find((p) => p.vendorId === vendorId && p.lines.some((l) => l.itemId === itemId) && !['Draft', 'Rejected', 'Cancelled'].includes(p.status));
  return last?.lines.find((l) => l.itemId === itemId)?.rate ?? findItem(db, itemId)?.stdCost ?? '0';
}

export function rate90dAvg(db: DB, itemId: string, now: Date): string | null {
  const since = now.getTime() - 90 * 86400000;
  const rates = db.pos.filter((p) => new Date(p.createdAt).getTime() >= since && !['Draft', 'Rejected', 'Cancelled'].includes(p.status))
    .flatMap((p) => p.lines.filter((l) => l.itemId === itemId).map((l) => l.rate));
  if (!rates.length) return null;
  return sum(rates).dividedBy(rates.length).toDecimalPlaces(2).toString();
}

export function poPreview(db: DB, vendorId: string, lines: { itemId: string; qty: string; rate: string }[], now: Date) {
  const vendor = findParty(db, vendorId);
  const pos = placeOfSupply(db.company.stateCode, vendor?.stateCode);
  const full = lines.map((l) => ({ ...l, gstRate: findItem(db, l.itemId)?.gstRate ?? '18' }));
  const totals = computeInvoice(full, pos.intraState);
  const flags: string[] = [];
  for (const l of full) {
    const avg = rate90dAvg(db, l.itemId, now);
    if (avg && D(l.rate).gt(D(avg).times(D(1).plus(D(db.settings.rateAnomalyPct).dividedBy(100))))) {
      const pct = D(l.rate).minus(avg).dividedBy(avg).times(100).toDecimalPlaces(1);
      flags.push(`${findItem(db, l.itemId)?.name}: rate ₹${l.rate} is ${pct}% above the 90-day average ₹${avg}`);
    }
  }
  const needsApproval = D(totals.grandTotal).gt(db.settings.poApprovalLimit);
  return { totals, intraState: pos.intraState, flags, needsApproval, lines: full };
}

export function createPO(c: Ctx, a: { vendorId: string; lines: { itemId: string; qty: string; rate: string }[]; expectedDate: string; prIds?: string[]; submit?: boolean }): PO {
  assertCan(c, 'po.create');
  const vendor = findParty(c.db, a.vendorId);
  if (!vendor || vendor.kind !== 'vendor') throw new DomainError('Pick a supplier.');
  const lines = a.lines.filter((l) => D(l.qty).gt(0));
  if (!lines.length) throw new DomainError('Add at least one line with quantity above zero.');
  if (lines.some((l) => D(l.rate).lte(0))) throw new DomainError('Every line needs a rate above zero.');
  const pv = poPreview(c.db, a.vendorId, lines, c.now);
  const po: PO = {
    id: uid(), no: nextNo(c, 'PO'), vendorId: a.vendorId, status: 'Draft', intraState: pv.intraState,
    lines: pv.lines.map((l) => ({ itemId: l.itemId, qty: D(l.qty).toString(), rate: r2(l.rate), gstRate: l.gstRate, receivedQty: '0' })),
    taxable: pv.totals.taxable, tax: pv.totals.tax, grandTotal: pv.totals.grandTotal, expectedDate: a.expectedDate,
    createdBy: c.user.id, createdAt: iso(c), history: [hist(c, 'Created')], prIds: a.prIds ?? [], rateFlags: pv.flags, messages: [],
  };
  c.db.pos.push(po);
  for (const prId of po.prIds) {
    const pr = c.db.prs.find((p) => p.id === prId);
    if (pr && pr.status === 'Approved') { pr.status = 'Converted to PO'; pr.poId = po.id; pr.history.push(hist(c, 'Converted to PO', po.no)); }
  }
  audit(c, 'po.created', 'po', po.id, `${po.no} for ${vendor.name}, ${po.grandTotal}`);
  emit(c, 'po.created', 'po', po.id, { no: po.no, total: po.grandTotal });
  for (const f of pv.flags) emit(c, 'anomaly.detected', 'po', po.id, { kind: 'rate_above_average', detail: f });
  if (a.submit !== false) submitPO(c, po.id);
  return po;
}

export function submitPO(c: Ctx, id: string) {
  assertCan(c, 'po.create');
  const po = c.db.pos.find((p) => p.id === id);
  if (!po || po.status !== 'Draft') throw new DomainError('Only a draft PO can be submitted.');
  if (D(po.grandTotal).gt(c.db.settings.poApprovalLimit)) {
    po.status = 'Pending approval';
    po.history.push(hist(c, 'Submitted for approval', `Above ₹${c.db.settings.poApprovalLimit}`));
  } else {
    po.status = 'Approved';
    po.history.push(hist(c, 'Auto-approved', `Within ₹${c.db.settings.poApprovalLimit} limit`));
    emit(c, 'po.approved', 'po', po.id, { no: po.no, auto: true }, ['documents', 'notifications']);
  }
  audit(c, 'po.submitted', 'po', po.id, `${po.no} → ${po.status}`);
}

export function decidePO(c: Ctx, id: string, approve: boolean, note?: string) {
  assertCan(c, 'po.approve');
  const po = c.db.pos.find((p) => p.id === id);
  if (!po || po.status !== 'Pending approval') throw new DomainError('This PO is not waiting for approval.');
  if (po.createdBy === c.user.id) throw new DomainError('Maker-checker: you cannot approve a PO you created.');
  po.status = approve ? 'Approved' : 'Rejected';
  po.history.push(hist(c, approve ? 'Approved' : 'Rejected', note));
  audit(c, approve ? 'po.approved' : 'po.rejected', 'po', po.id, `${po.no} ${po.status}${note ? ` — ${note}` : ''}`);
  emit(c, approve ? 'po.approved' : 'po.rejected', 'po', po.id, { no: po.no }, ['documents', 'notifications']);
}

export function sendPO(c: Ctx, id: string) {
  assertCan(c, 'po.send');
  const po = c.db.pos.find((p) => p.id === id);
  if (!po || po.status !== 'Approved') throw new DomainError('Only an approved PO can be sent.');
  const v = findParty(c.db, po.vendorId)!;
  po.status = 'Sent';
  po.messages.push(message(c, 'WhatsApp', v.phone), message(c, 'Email', v.email ?? '—'));
  po.history.push(hist(c, 'Sent to vendor', 'WhatsApp + email queued (mock mode)'));
  audit(c, 'po.sent', 'po', po.id, `${po.no} sent to ${v.name}`);
  emit(c, 'po.sent', 'po', po.id, { no: po.no }, ['notifications']);
}

export function vendorConfirmPO(c: Ctx, id: string) {
  const po = c.db.pos.find((p) => p.id === id);
  if (!po || po.status !== 'Sent') throw new DomainError('Only a sent PO can be confirmed by the vendor.');
  po.status = 'Vendor confirmed';
  po.history.push(hist(c, 'Vendor confirmed', 'Recorded manually (vendor confirm link is simulated in demo mode)'));
  audit(c, 'po.vendor_confirmed', 'po', po.id, `${po.no} vendor confirmed`);
  emit(c, 'po.vendor_confirmed', 'po', po.id, { no: po.no });
}

const RECEIVABLE: PO['status'][] = ['Approved', 'Sent', 'Vendor confirmed', 'Partially received'];
export const isReceivable = (po: PO) => RECEIVABLE.includes(po.status);

export function createGRN(c: Ctx, a: { poId: string; lines: { itemId: string; qty: string; lot?: string }[] }): GRN {
  assertCan(c, 'grn.create');
  const po = c.db.pos.find((p) => p.id === a.poId);
  if (!po || !isReceivable(po)) throw new DomainError('This PO cannot receive goods in its current state.');
  const lines = a.lines.filter((l) => D(l.qty).gt(0));
  if (!lines.length) throw new DomainError('Enter the quantity received for at least one item.');
  const tol = D(1).plus(D(c.db.settings.overReceiptTolerancePct).dividedBy(100));
  const grn: GRN = { id: uid(), no: nextNo(c, 'GRN'), poId: po.id, vendorId: po.vendorId, status: 'QC pending', lines: [],
    createdBy: c.user.id, createdAt: iso(c), history: [hist(c, 'Posted', 'Stock placed on QC hold')] };
  for (const l of lines) {
    const pl = po.lines.find((x) => x.itemId === l.itemId);
    if (!pl) throw new DomainError('Item is not on this PO.');
    const it = mustItem(c.db, l.itemId);
    if (it.batchTracked && !l.lot) throw new DomainError(`${it.name} is batch-tracked — enter a lot number.`);
    const newRecv = D(pl.receivedQty).plus(l.qty);
    if (newRecv.gt(D(pl.qty).times(tol))) throw new DomainError(`${it.name}: receiving ${newRecv} exceeds the ordered ${pl.qty} beyond the ${c.db.settings.overReceiptTolerancePct}% tolerance.`);
    pl.receivedQty = newRecv.toString();
    move(c, { itemId: l.itemId, location: 'QC', qty: l.qty, rate: pl.rate, type: 'GRN_TO_QC', ref: grn.no, refId: grn.id });
    grn.lines.push({ itemId: l.itemId, qty: D(l.qty).toString(), rate: pl.rate, lot: l.lot, accepted: '0', rejected: '0' });
  }
  const allIn = po.lines.every((l) => D(l.receivedQty).gte(l.qty));
  po.status = allIn ? 'Closed' : 'Partially received';
  po.history.push(hist(c, allIn ? 'Fully received' : 'Partially received', grn.no));
  c.db.grns.push(grn);
  audit(c, 'grn.posted', 'grn', grn.id, `${grn.no} against ${po.no}`);
  emit(c, 'grn.posted', 'grn', grn.id, { no: grn.no, po: po.no }, ['inventory', 'quality']);
  return grn;
}

export function decideQC(c: Ctx, grnId: string, decisions: { accepted: string; rejected: string }[]) {
  assertCan(c, 'qc.decide');
  const grn = c.db.grns.find((g) => g.id === grnId);
  if (!grn || grn.status !== 'QC pending') throw new DomainError('This receipt is not waiting for QC.');
  let acceptedValue = D(0);
  const accounts = new Map<string, ReturnType<typeof D>>();
  grn.lines.forEach((l, i) => {
    const d = decisions[i] ?? { accepted: l.qty, rejected: '0' };
    const acc = D(d.accepted || 0), rej = D(d.rejected || 0);
    if (acc.isNegative() || rej.isNegative() || !acc.plus(rej).equals(l.qty)) {
      throw new DomainError(`Accepted + rejected must equal received (${l.qty}) for every line.`);
    }
    const it = mustItem(c.db, l.itemId);
    if (acc.gt(0)) {
      move(c, { itemId: l.itemId, location: 'QC', qty: acc.negated().toString(), rate: l.rate, type: 'QC_ACCEPT', ref: grn.no, refId: grn.id });
      move(c, { itemId: l.itemId, location: 'MAIN', qty: acc.toString(), rate: l.rate, type: 'QC_ACCEPT', ref: grn.no, refId: grn.id });
      const v = acc.times(l.rate);
      acceptedValue = acceptedValue.plus(v);
      const acct = inventoryAccount(it);
      accounts.set(acct, (accounts.get(acct) ?? D(0)).plus(v));
    }
    if (rej.gt(0)) move(c, { itemId: l.itemId, location: 'QC', qty: rej.negated().toString(), rate: l.rate, type: 'QC_REJECT', ref: grn.no, refId: grn.id });
    l.accepted = acc.toString();
    l.rejected = rej.toString();
  });
  const anyAcc = grn.lines.some((l) => D(l.accepted).gt(0));
  const anyRej = grn.lines.some((l) => D(l.rejected).gt(0));
  grn.status = anyAcc && anyRej ? 'Partially accepted' : anyAcc ? 'Accepted' : 'Rejected';
  grn.history.push(hist(c, `QC: ${grn.status}`));
  if (acceptedValue.gt(0)) {
    post(c, { type: 'Stock', narration: `Goods accepted after QC — ${grn.no}`, ref: grn.no, lines: [
      ...[...accounts.entries()].map(([account, v]) => ({ account, dr: v.toString(), cr: '0' })),
      { account: 'GRN Clearing (Received Not Invoiced)', dr: '0', cr: acceptedValue.toString() }] });
  }
  audit(c, 'qc.decided', 'grn', grn.id, `${grn.no} ${grn.status}`);
  emit(c, 'qc.decided', 'grn', grn.id, { no: grn.no, status: grn.status }, ['inventory', 'accounting']);
}

/** One-click: create draft PRs for every item at or below reorder level. */
export function lowStockItems(db: DB) {
  return db.items.filter((i) => i.type !== 'SERVICE' && D(i.reorderLevel).gt(0) && availableQty(db, i.id).lte(i.reorderLevel));
}

// ───────────────────────── production ─────────────────────────

export function createWO(c: Ctx, a: { itemId: string; qty: string; dueDate: string }): WO {
  assertCan(c, 'wo.create');
  const it = mustItem(c.db, a.itemId);
  if (!c.db.boms.some((b) => b.itemId === it.id)) throw new DomainError(`${it.name} has no BOM. Add a BOM before planning production.`);
  if (!D(a.qty || 0).gt(0)) throw new DomainError('Quantity must be above zero.');
  const wo: WO = { id: uid(), no: nextNo(c, 'WO'), itemId: it.id, qty: D(a.qty).toString(), status: 'Planned', goodQty: '0', rejectQty: '0',
    dueDate: a.dueDate, createdBy: c.user.id, createdAt: iso(c), history: [hist(c, 'Planned')], running: false, runMinutes: 0,
    downtime: [], issuedValue: '0', rejectReasons: [] };
  c.db.wos.push(wo);
  audit(c, 'wo.created', 'wo', wo.id, `${wo.no} ${wo.qty} × ${it.name}`);
  emit(c, 'wo.created', 'wo', wo.id, { no: wo.no });
  return wo;
}

export function woRequirements(db: DB, wo: { itemId: string; qty: string }) {
  const bom = db.boms.find((b) => b.itemId === wo.itemId);
  return (bom?.lines ?? []).map((l) => {
    const need = D(l.qty).times(wo.qty);
    const avail = availableQty(db, l.itemId);
    return { itemId: l.itemId, need: need.toString(), available: avail.toString(), short: need.gt(avail) };
  });
}

export function releaseWO(c: Ctx, id: string) {
  assertCan(c, 'wo.release');
  const wo = c.db.wos.find((w) => w.id === id);
  if (!wo || wo.status !== 'Planned') throw new DomainError('Only a planned job can be released.');
  const reqs = woRequirements(c.db, wo);
  const short = reqs.filter((r) => r.short);
  if (short.length) throw new DomainError(`Material short: ${short.map((s) => `${findItem(c.db, s.itemId)?.name} (need ${s.need}, have ${s.available})`).join(', ')}`);
  let total = D(0);
  const byAcct = new Map<string, ReturnType<typeof D>>();
  for (const r of reqs) {
    const it = mustItem(c.db, r.itemId);
    const rate = avgCost(c.db, r.itemId);
    move(c, { itemId: r.itemId, location: 'MAIN', qty: D(r.need).negated().toString(), rate: rate.toString(), type: 'ISSUE_TO_WO', ref: wo.no, refId: wo.id });
    const v = D(r.need).times(rate).toDecimalPlaces(2);
    total = total.plus(v);
    byAcct.set(inventoryAccount(it), (byAcct.get(inventoryAccount(it)) ?? D(0)).plus(v));
  }
  wo.issuedValue = r2(total);
  wo.status = 'Released';
  wo.history.push(hist(c, 'Released', `Material issued to WIP: ₹${wo.issuedValue}`));
  post(c, { type: 'Stock', narration: `Material issued to ${wo.no}`, ref: wo.no, lines: [
    { account: 'Work in Progress', dr: total.toString(), cr: '0' },
    ...[...byAcct.entries()].map(([account, v]) => ({ account, dr: '0', cr: v.toString() }))] });
  audit(c, 'wo.released', 'wo', wo.id, `${wo.no} released, material issued`);
  emit(c, 'material.issued', 'wo', wo.id, { no: wo.no, value: wo.issuedValue }, ['accounting']);
}

function accrueRun(c: Ctx, wo: WO) {
  if (wo.running && wo.runStartedAt) {
    wo.runMinutes += Math.max(0, Math.round((c.now.getTime() - new Date(wo.runStartedAt).getTime()) / 60000));
  }
  wo.running = false;
  wo.runStartedAt = undefined;
}

export function startWO(c: Ctx, id: string) {
  assertCan(c, 'floor.report');
  const wo = c.db.wos.find((w) => w.id === id);
  if (!wo || !['Released', 'In progress'].includes(wo.status)) throw new DomainError('Release this job before starting it.');
  if (wo.running) return;
  wo.status = 'In progress';
  wo.running = true;
  wo.runStartedAt = iso(c);
  wo.history.push(hist(c, 'Started'));
  audit(c, 'wo.started', 'wo', wo.id, `${wo.no} started`);
  emit(c, 'operation.started', 'wo', wo.id, { no: wo.no });
}

export function pauseWO(c: Ctx, id: string, reason: string) {
  assertCan(c, 'floor.report');
  const wo = c.db.wos.find((w) => w.id === id);
  if (!wo || !wo.running) throw new DomainError('This job is not running.');
  accrueRun(c, wo);
  wo.downtime.push({ reason, at: iso(c) });
  wo.history.push(hist(c, 'Paused', reason));
  audit(c, 'wo.paused', 'wo', wo.id, `${wo.no} paused: ${reason}`);
  emit(c, 'downtime.logged', 'wo', wo.id, { no: wo.no, reason });
}

export function reportProduction(c: Ctx, id: string, a: { good?: string; rejected?: string; reason?: string }) {
  assertCan(c, 'floor.report');
  const wo = c.db.wos.find((w) => w.id === id);
  if (!wo || wo.status !== 'In progress') throw new DomainError('Start the job before reporting.');
  const g = D(a.good || 0), r = D(a.rejected || 0);
  if (g.isNegative() || r.isNegative() || (g.isZero() && r.isZero())) throw new DomainError('Enter a quantity above zero.');
  if (r.gt(0) && !a.reason) throw new DomainError('Pick a rejection reason.');
  wo.goodQty = D(wo.goodQty).plus(g).toString();
  wo.rejectQty = D(wo.rejectQty).plus(r).toString();
  if (r.gt(0)) wo.rejectReasons.push({ reason: a.reason!, qty: r.toString() });
  wo.history.push(hist(c, 'Reported', `${g} good${r.gt(0) ? `, ${r} rejected (${a.reason})` : ''}`));
  audit(c, 'wo.reported', 'wo', wo.id, `${wo.no}: +${g} good, +${r} rejected`);
  emit(c, 'production.reported', 'wo', wo.id, { no: wo.no, good: g.toString(), rejected: r.toString() });
  const total = D(wo.goodQty).plus(wo.rejectQty);
  if (total.gt(0) && D(wo.rejectQty).dividedBy(total).gt(0.05)) {
    emit(c, 'anomaly.detected', 'wo', wo.id, { kind: 'high_rejection', pct: D(wo.rejectQty).dividedBy(total).times(100).toFixed(1) });
  }
}

export function completeWO(c: Ctx, id: string) {
  assertCan(c, 'floor.report');
  const wo = c.db.wos.find((w) => w.id === id);
  if (!wo || wo.status !== 'In progress') throw new DomainError('Only a job in progress can be completed.');
  if (!D(wo.goodQty).gt(0)) throw new DomainError('Report the good quantity before completing.');
  accrueRun(c, wo);
  const it = mustItem(c.db, wo.itemId);
  const fgValue = D(wo.goodQty).times(it.stdCost).toDecimalPlaces(2);
  move(c, { itemId: it.id, location: 'MAIN', qty: wo.goodQty, rate: it.stdCost, type: 'FG_RECEIPT', ref: wo.no, refId: wo.id });
  const variance = D(wo.issuedValue).minus(fgValue);
  const lines: VoucherLine[] = [
    { account: 'Inventory – Finished Goods', dr: fgValue.toString(), cr: '0' },
    { account: 'Work in Progress', dr: '0', cr: wo.issuedValue },
  ];
  if (!variance.isZero()) lines.push({ account: 'Production Variance', dr: variance.gt(0) ? variance.toString() : '0', cr: variance.lt(0) ? variance.abs().toString() : '0' });
  post(c, { type: 'Stock', narration: `FG receipt & variance — ${wo.no}`, ref: wo.no, lines });
  wo.status = 'Completed';
  wo.history.push(hist(c, 'Completed', `${wo.goodQty} good to stock, variance ₹${r2(variance)}`));
  audit(c, 'wo.completed', 'wo', wo.id, `${wo.no} completed; ${wo.goodQty} ${it.uom} to stock`);
  emit(c, 'fg.received', 'wo', wo.id, { no: wo.no, qty: wo.goodQty, variance: r2(variance) }, ['inventory', 'accounting']);
}

export function closeWO(c: Ctx, id: string) {
  assertCan(c, 'wo.release');
  const wo = c.db.wos.find((w) => w.id === id);
  if (!wo || wo.status !== 'Completed') throw new DomainError('Only a completed job can be closed.');
  wo.status = 'Closed';
  wo.history.push(hist(c, 'Closed'));
  audit(c, 'wo.closed', 'wo', wo.id, `${wo.no} closed`);
  emit(c, 'wo.closed', 'wo', wo.id, { no: wo.no });
}

// ───────────────────────── sales ─────────────────────────

export function createLead(c: Ctx, a: Omit<Lead, 'id' | 'createdAt' | 'ownerId' | 'stage'>) {
  assertCan(c, 'lead.manage');
  if (!a.name.trim()) throw new DomainError('Enter a contact name.');
  const lead: Lead = { ...a, id: uid(), stage: 'New', ownerId: c.user.id, createdAt: iso(c), value: r2(a.value || 0) };
  c.db.leads.push(lead);
  audit(c, 'lead.created', 'lead', lead.id, `Lead ${lead.company || lead.name}`);
  return lead;
}

export function moveLead(c: Ctx, id: string, stage: LeadStage) {
  assertCan(c, 'lead.manage');
  const lead = c.db.leads.find((l) => l.id === id);
  if (!lead) throw new DomainError('Lead not found');
  if (c.user.role === 'salesperson' && lead.ownerId !== c.user.id) throw new DomainError('You can only update your own leads.');
  lead.stage = stage;
  audit(c, 'lead.stage', 'lead', lead.id, `${lead.company || lead.name} → ${stage}`);
}

export function customerOutstanding(db: DB, customerId: string) {
  return sum(db.invoices.filter((i) => i.customerId === customerId).map((i) => D(i.grandTotal).minus(i.paid)));
}

export function discountLimit(db: DB, role: Role): string {
  return db.settings.discountLimitPct[role] ?? '0';
}

export function createSO(c: Ctx, a: { customerId: string; lines: { itemId: string; qty: string; discountPct: string }[] }): SO {
  assertCan(c, 'so.create');
  const cust = findParty(c.db, a.customerId);
  if (!cust || cust.kind !== 'customer') throw new DomainError('Pick a customer.');
  if (c.user.role === 'salesperson' && cust.salespersonId && cust.salespersonId !== c.user.id) throw new DomainError('This customer is assigned to another salesperson.');
  const lines = a.lines.filter((l) => D(l.qty || 0).gt(0));
  if (!lines.length) throw new DomainError('Add at least one item.');
  const pos = placeOfSupply(c.db.company.stateCode, cust.stateCode);
  const soLines = lines.map((l) => {
    const it = mustItem(c.db, l.itemId);
    return { itemId: it.id, qty: D(l.qty).toString(), rate: it.salePrice, gstRate: salesGstRate(c.db, it), discountPct: D(l.discountPct || 0).toString() };
  });
  const totals = computeInvoice(soLines, pos.intraState);
  const reasons: string[] = [];
  const lim = discountLimit(c.db, c.user.role);
  if (soLines.some((l) => D(l.discountPct).gt(lim))) reasons.push(`Discount above your ${lim}% limit`);
  const exposure = customerOutstanding(c.db, cust.id).plus(totals.grandTotal);
  if (cust.creditLimit && exposure.gt(cust.creditLimit)) reasons.push(`Credit limit ₹${cust.creditLimit} exceeded (exposure ₹${r2(exposure)})`);
  const so: SO = { id: uid(), no: nextNo(c, 'SO'), customerId: cust.id, lines: soLines, intraState: pos.intraState,
    taxable: totals.taxable, tax: totals.tax, grandTotal: totals.grandTotal, createdBy: c.user.id, createdAt: iso(c),
    status: reasons.length ? 'Pending approval' : 'Confirmed', approvalReasons: reasons,
    history: [hist(c, 'Created'), hist(c, reasons.length ? 'Sent for approval' : 'Confirmed', reasons.join('; ') || 'Credit check passed')] };
  c.db.sos.push(so);
  audit(c, 'so.created', 'so', so.id, `${so.no} for ${cust.name}, ${so.grandTotal} → ${so.status}`);
  emit(c, 'so.created', 'so', so.id, { no: so.no, status: so.status });
  return so;
}

export function decideSO(c: Ctx, id: string, approve: boolean, note?: string) {
  assertCan(c, 'so.approve');
  const so = c.db.sos.find((s) => s.id === id);
  if (!so || so.status !== 'Pending approval') throw new DomainError('This order is not waiting for approval.');
  if (so.createdBy === c.user.id) throw new DomainError('Maker-checker: you cannot approve your own order.');
  so.status = approve ? 'Confirmed' : 'Rejected';
  so.history.push(hist(c, approve ? 'Approved' : 'Rejected', note));
  audit(c, approve ? 'so.approved' : 'so.rejected', 'so', so.id, `${so.no} ${so.status}`);
  emit(c, approve ? 'so.confirmed' : 'so.rejected', 'so', so.id, { no: so.no });
}

// ───────────────────────── billing ─────────────────────────

export const openShiftFor = (db: DB, counter: string) => db.shifts.find((s) => s.counter === counter && s.status === 'Open');

export function openShift(c: Ctx, openingCash: string): Shift {
  assertCan(c, 'pos.shift');
  if (openShiftFor(c.db, c.db.company.counter)) throw new DomainError('A shift is already open on this counter.');
  if (D(openingCash || 0).isNegative()) throw new DomainError('Opening cash cannot be negative.');
  const s: Shift = { id: uid(), counter: c.db.company.counter, openedBy: c.user.id, openedAt: iso(c), openingCash: r2(openingCash || 0), status: 'Open' };
  c.db.shifts.push(s);
  audit(c, 'shift.opened', 'shift', s.id, `Shift opened with ₹${s.openingCash}`);
  emit(c, 'shift.opened', 'shift', s.id, { counter: s.counter });
  return s;
}

export function shiftCashExpected(db: DB, shift: Shift) {
  const cash = sum(db.invoices.filter((i) => i.shiftId === shift.id).flatMap((i) => i.payments.filter((p) => p.mode === 'Cash').map((p) => p.amount)));
  return D(shift.openingCash).plus(cash);
}

export function closeShift(c: Ctx, countedCash: string) {
  assertCan(c, 'pos.shift');
  const s = openShiftFor(c.db, c.db.company.counter);
  if (!s) throw new DomainError('No open shift.');
  const expected = shiftCashExpected(c.db, s);
  const variance = D(countedCash || 0).minus(expected);
  s.closedAt = iso(c);
  s.expectedCash = r2(expected);
  s.countedCash = r2(countedCash || 0);
  s.variance = r2(variance);
  s.status = variance.isZero() ? 'Closed' : 'Variance pending';
  audit(c, 'shift.closed', 'shift', s.id, `Shift closed; expected ₹${s.expectedCash}, counted ₹${s.countedCash}, variance ₹${s.variance}`);
  emit(c, 'shift.closed', 'shift', s.id, { variance: s.variance });
  if (!variance.isZero()) emit(c, 'anomaly.detected', 'shift', s.id, { kind: 'cash_variance', variance: s.variance });
}

export function approveShiftVariance(c: Ctx, shiftId: string) {
  assertCan(c, 'pos.shift_variance_approve');
  const s = c.db.shifts.find((x) => x.id === shiftId);
  if (!s || s.status !== 'Variance pending') throw new DomainError('No variance waiting for sign-off.');
  if (s.openedBy === c.user.id) throw new DomainError('Maker-checker: another manager must sign off your own shift.');
  const v = D(s.variance!);
  post(c, { type: 'Journal', narration: `Cash variance on shift ${s.counter}`, ref: s.id.slice(0, 8), lines: v.gt(0)
    ? [{ account: 'Cash', dr: v.toString(), cr: '0' }, { account: 'Cash Short/Over', dr: '0', cr: v.toString() }]
    : [{ account: 'Cash Short/Over', dr: v.abs().toString(), cr: '0' }, { account: 'Cash', dr: '0', cr: v.abs().toString() }] });
  s.status = 'Closed';
  s.approvedBy = c.user.id;
  audit(c, 'shift.variance_approved', 'shift', s.id, `Variance ₹${s.variance} signed off`);
}

const PAY_ACCOUNT: Record<PaymentMode, string> = { Cash: 'Cash', UPI: 'UPI Clearing', Card: 'Card Clearing', Bank: 'Bank', Credit: 'Accounts Receivable' };

export interface BillInput {
  customerId: string | null;
  lines: { itemId: string; qty: string; discountPct: string }[];
  payments: { mode: PaymentMode; amount: string; ref?: string }[];
  managerPin?: string;
  soId?: string;
}

export function billPreview(db: DB, customerId: string | null, lines: BillInput['lines']) {
  const cust = findParty(db, customerId);
  const pos = placeOfSupply(db.company.stateCode, cust?.stateCode);
  const full = lines.map((l) => {
    const it = findItem(db, l.itemId)!;
    return { item: it, qty: l.qty, rate: it.salePrice, gstRate: salesGstRate(db, it), discountPct: l.discountPct || '0' };
  });
  const totals = computeInvoice(full, pos.intraState);
  return { ...pos, totals, full };
}

export function finalizeInvoice(c: Ctx, a: BillInput): Invoice {
  assertCan(c, 'pos.bill');
  const source: Invoice['source'] = a.soId ? 'SO' : 'POS';
  const shift = openShiftFor(c.db, c.db.company.counter);
  if (source === 'POS' && !shift) throw new DomainError('Open a shift before billing.');
  const lines = a.lines.filter((l) => D(l.qty || 0).gt(0));
  if (!lines.length) throw new DomainError('The cart is empty.');
  const cust = a.customerId ? findParty(c.db, a.customerId) : undefined;

  // Discount limit with Manager PIN override
  let overrideBy: string | undefined;
  const lim = discountLimit(c.db, c.user.role);
  if (source === 'POS' && lines.some((l) => D(l.discountPct || 0).gt(lim))) {
    const mgr = c.db.users.find((u) => u.active && (u.role === 'manager' || u.role === 'admin' || u.role === 'super_admin') && a.managerPin && u.pin === a.managerPin && u.id !== c.user.id);
    if (!mgr) throw new DomainError(`Discount above your ${lim}% limit needs a valid Manager PIN.`);
    overrideBy = mgr.id;
  }

  const pv = billPreview(c.db, a.customerId, lines);
  const total = D(pv.totals.grandTotal);
  const payments: Payment[] = a.payments.filter((p) => D(p.amount || 0).gt(0)).map((p) => ({ mode: p.mode, amount: r2(p.amount), ref: p.ref, at: iso(c) }));
  for (const p of payments) if ((p.mode === 'UPI' || p.mode === 'Card') && !p.ref) throw new DomainError(`Enter the ${p.mode} reference number.`);
  const paidNow = sum(payments.filter((p) => p.mode !== 'Credit').map((p) => p.amount));
  const credit = sum(payments.filter((p) => p.mode === 'Credit').map((p) => p.amount));
  if (!paidNow.plus(credit).equals(total)) throw new DomainError(`Payments (₹${r2(paidNow.plus(credit))}) must equal the bill total (₹${r2(total)}).`);
  if (credit.gt(0) && !cust) throw new DomainError('Credit sale needs a registered customer.');

  const no = nextNo(c, c.db.company.counter, 5);
  if (!isValidInvoiceNumber(no)) throw new DomainError(`Invoice number ${no} breaks CGST Rule 46 (max 16 chars).`);
  const inv: Invoice = {
    id: uid(), no, date: iso(c), source, customerId: cust?.id ?? null, customerName: cust?.name ?? 'Walk-in customer',
    customerGstin: cust?.gstin, posStateCode: pv.posStateCode, intraState: pv.intraState,
    lines: pv.full.map((l, i): InvoiceLine => ({ itemId: l.item.id, name: l.item.name, hsn: l.item.hsn, uom: l.item.uom, qty: D(l.qty).toString(),
      rate: l.rate, gstRate: l.gstRate, discountPct: D(l.discountPct).toString(), ...pick(pv.totals.lines[i]) })),
    taxable: pv.totals.taxable, cgst: pv.totals.cgst, sgst: pv.totals.sgst, igst: pv.totals.igst, roundOff: pv.totals.roundOff,
    grandTotal: pv.totals.grandTotal, payments, paid: r2(paidNow), status: paidNow.gte(total) ? 'Paid' : paidNow.gt(0) ? 'Partially paid' : 'Finalized',
    shiftId: source === 'POS' ? shift?.id : undefined, soId: a.soId, createdBy: c.user.id, overrideBy, messages: [],
    docType: isGstRegistered(c.db) ? 'Tax invoice' : 'Bill of supply',
  };

  // Stock out at weighted-average cost, COGS posting
  let cogs = D(0);
  const cogsByAcct = new Map<string, ReturnType<typeof D>>();
  for (const l of inv.lines) {
    const it = mustItem(c.db, l.itemId);
    if (it.type === 'SERVICE') continue;
    const rate = avgCost(c.db, it.id);
    move(c, { itemId: it.id, location: 'MAIN', qty: D(l.qty).negated().toString(), rate: rate.toString(), type: 'SALE', ref: inv.no, refId: inv.id });
    const v = D(l.qty).times(rate).toDecimalPlaces(2);
    cogs = cogs.plus(v);
    cogsByAcct.set(inventoryAccount(it), (cogsByAcct.get(inventoryAccount(it)) ?? D(0)).plus(v));
  }

  const ro = D(inv.roundOff);
  post(c, { type: 'Sales', narration: `Sales invoice ${inv.no} — ${inv.customerName}`, ref: inv.no, lines: [
    ...payments.map((p) => ({ account: PAY_ACCOUNT[p.mode], dr: p.amount, cr: '0' })),
    { account: 'Sales', dr: '0', cr: inv.taxable },
    { account: 'Output CGST', dr: '0', cr: inv.cgst },
    { account: 'Output SGST', dr: '0', cr: inv.sgst },
    { account: 'Output IGST', dr: '0', cr: inv.igst },
    { account: 'Round Off', dr: ro.lt(0) ? ro.abs().toString() : '0', cr: ro.gt(0) ? ro.toString() : '0' },
  ] });
  if (cogs.gt(0)) {
    post(c, { type: 'Stock', narration: `COGS for ${inv.no}`, ref: inv.no, lines: [
      { account: 'Cost of Goods Sold', dr: cogs.toString(), cr: '0' },
      ...[...cogsByAcct.entries()].map(([account, v]) => ({ account, dr: '0', cr: v.toString() }))] });
  }
  if (cust?.whatsappOptIn) inv.messages.push(message(c, 'WhatsApp', cust.phone));
  if (cust?.email) inv.messages.push(message(c, 'Email', cust.email));
  c.db.invoices.push(inv);
  if (a.soId) {
    const so = c.db.sos.find((s) => s.id === a.soId)!;
    so.status = 'Invoiced';
    so.invoiceId = inv.id;
    so.history.push(hist(c, 'Invoiced', inv.no));
  }
  audit(c, 'invoice.finalized', 'invoice', inv.id, `${inv.no} ${inv.customerName} ₹${inv.grandTotal}${overrideBy ? ` (discount override by ${userName(c.db, overrideBy)})` : ''}`);
  emit(c, 'invoice.finalized', 'invoice', inv.id, { no: inv.no, total: inv.grandTotal }, ['accounting', 'inventory', 'gst', 'notifications']);
  return inv;
}

function pick(t: { taxable: string; cgst: string; sgst: string; igst: string; total: string }) {
  return { taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total };
}

export function invoiceFromSO(c: Ctx, soId: string): Invoice {
  const so = c.db.sos.find((s) => s.id === soId);
  if (!so || so.status !== 'Confirmed') throw new DomainError('Only a confirmed order can be invoiced.');
  const pv = billPreview(c.db, so.customerId, so.lines);
  return finalizeInvoice(c, { customerId: so.customerId, soId, lines: so.lines, payments: [{ mode: 'Credit', amount: pv.totals.grandTotal }] });
}

export function recordReceipt(c: Ctx, invoiceId: string, amount: string, mode: Exclude<PaymentMode, 'Credit'>, ref?: string) {
  assertCan(c, 'receipt.record');
  const inv = c.db.invoices.find((i) => i.id === invoiceId);
  if (!inv) throw new DomainError('Invoice not found');
  const due = D(inv.grandTotal).minus(inv.paid);
  const amt = D(amount || 0);
  if (!amt.gt(0) || amt.gt(due)) throw new DomainError(`Amount must be between ₹0.01 and the balance due ₹${r2(due)}.`);
  inv.payments.push({ mode, amount: r2(amt), ref, at: iso(c) });
  inv.paid = r2(D(inv.paid).plus(amt));
  inv.status = D(inv.paid).gte(inv.grandTotal) ? 'Paid' : 'Partially paid';
  post(c, { type: 'Receipt', narration: `Receipt against ${inv.no}`, ref: inv.no, lines: [
    { account: PAY_ACCOUNT[mode], dr: amt.toString(), cr: '0' }, { account: 'Accounts Receivable', dr: '0', cr: amt.toString() }] });
  audit(c, 'payment.received', 'invoice', inv.id, `₹${r2(amt)} received against ${inv.no} (${mode})`);
  emit(c, 'payment.received', 'invoice', inv.id, { no: inv.no, amount: r2(amt) }, ['accounting']);
}

// ───────────────────────── GST / config ─────────────────────────

export function addComplianceRule(c: Ctx, a: { key: string; label: string; value: string; effectiveFrom: string; source: string }) {
  assertCan(c, 'compliance.edit');
  if (!a.value.trim() || !a.source.trim()) throw new DomainError('Value and source URL are both required.');
  c.db.compliance.push({ id: uid(), ...a, verified: false, createdBy: c.user.id, createdAt: iso(c) });
  audit(c, 'compliance.rule_versioned', 'compliance_rule', a.key, `${a.label} = ${a.value} from ${a.effectiveFrom}`);
}

export function verifyComplianceRule(c: Ctx, id: string) {
  assertCan(c, 'compliance.edit');
  const r = c.db.compliance.find((x) => x.id === id);
  if (!r) throw new DomainError('Rule not found');
  r.verified = true;
  audit(c, 'compliance.rule_verified', 'compliance_rule', r.key, `${r.label} verified against source`);
}

export function gstSignoff(c: Ctx, period: string, type: 'GSTR-1' | 'GSTR-3B', summary: string) {
  assertCan(c, 'gst.signoff');
  if (c.db.gstSignoffs.some((s) => s.period === period && s.type === type)) throw new DomainError(`${type} for ${period} is already signed off.`);
  c.db.gstSignoffs.push({ period, type, by: c.user.id, at: iso(c), summary });
  audit(c, 'gst.signoff', 'gst_return', `${type}:${period}`, `${type} ${period} signed off — ${summary}`);
  emit(c, 'gst.signed_off', 'gst_return', `${type}:${period}`, { period, type });
}

export function updateSettings(c: Ctx, patch: Partial<DB['settings']>) {
  assertCan(c, 'settings.manage');
  c.db.settings = { ...c.db.settings, ...patch };
  audit(c, 'settings.updated', 'settings', 'company', `Updated: ${Object.keys(patch).join(', ')}`);
}

// ───────────────────────── reporting helpers ─────────────────────────

export function trialBalance(db: DB) {
  const map = new Map<string, { dr: ReturnType<typeof D>; cr: ReturnType<typeof D> }>();
  for (const v of db.vouchers) for (const l of v.lines) {
    const e = map.get(l.account) ?? { dr: D(0), cr: D(0) };
    e.dr = e.dr.plus(l.dr);
    e.cr = e.cr.plus(l.cr);
    map.set(l.account, e);
  }
  return map;
}

export function accountBalance(db: DB, account: string) {
  const e = trialBalance(db).get(account);
  return e ? e.dr.minus(e.cr) : D(0);
}

export { computeLine };

// ───────────────────────── masters ─────────────────────────

export function createItem(c: Ctx, a: Omit<import('./types').Item, 'id' | 'aliases'> & { aliases?: string[] }) {
  assertCan(c, 'settings.manage');
  if (!a.code.trim() || !a.name.trim()) throw new DomainError('Item code and name are required.');
  if (c.db.items.some((i) => i.code.toLowerCase() === a.code.trim().toLowerCase())) throw new DomainError(`Item code ${a.code} already exists.`);
  if (!/^\d{4,8}$/.test(a.hsn)) throw new DomainError('HSN/SAC must be 4–8 digits.');
  const item = { ...a, code: a.code.trim(), name: a.name.trim(), id: uid(), aliases: a.aliases ?? [] };
  c.db.items.push(item);
  audit(c, 'item.created', 'item', item.id, `${item.code} ${item.name}`);
  emit(c, 'master.created', 'item', item.id, { code: item.code });
  return item;
}

export function createParty(c: Ctx, a: Omit<import('./types').Party, 'id'>) {
  assertCan(c, 'settings.manage');
  if (!a.name.trim()) throw new DomainError('Name is required.');
  if (a.gstin) {
    const { validateGstin } = gstRules;
    const v = validateGstin(a.gstin);
    if (!v.valid) throw new DomainError(`GSTIN: ${v.error}`);
    if (c.db.parties.some((p) => p.gstin === a.gstin!.toUpperCase())) throw new DomainError('A party with this GSTIN already exists.');
    a = { ...a, gstin: a.gstin.toUpperCase(), stateCode: v.stateCode! };
  }
  const p = { ...a, id: uid() };
  c.db.parties.push(p);
  audit(c, 'party.created', 'party', p.id, `${p.kind} ${p.name}`);
  emit(c, 'master.created', 'party', p.id, { name: p.name });
  return p;
}

// ───────────────────────── company setup & users ─────────────────────────

/** True when the company has a GSTIN. Unregistered businesses can't charge GST. */
export const isGstRegistered = (db: DB) => !!db.company.gstin;

/** GST rate charged on a sale: the item's rate when registered, otherwise 0 (Bill of Supply). */
const salesGstRate = (db: DB, it: Item) => (isGstRegistered(db) ? it.gstRate : '0');

/**
 * Company profile. GSTIN is optional: leave it blank for an unregistered business and give the state instead.
 * When a GSTIN is given, state and PAN are taken from it.
 */
export function updateCompany(c: Ctx, a: Partial<Omit<import('./types').Company, 'pan'>>) {
  assertCan(c, 'settings.manage');
  const next = { ...c.db.company, ...a };
  if (!next.name.trim()) throw new DomainError('Company name is required.');
  const gstin = (next.gstin ?? '').trim().toUpperCase();
  const had = c.db.company.gstin;
  if (c.db.invoices.length && had && had !== gstin) {
    throw new DomainError(gstin ? 'GSTIN cannot change after invoices exist. Register a new GSTIN as a separate company.' : 'GSTIN cannot be removed after invoices have been issued with it.');
  }
  let stateCode = next.stateCode;
  let pan = gstin ? '' : next.pan;
  if (gstin) {
    const v = gstRules.validateGstin(gstin);
    if (!v.valid) throw new DomainError(`GSTIN: ${v.error} Leave it blank if you are not GST-registered.`);
    stateCode = v.stateCode!;
    pan = v.pan!;
  } else if (!gstRules.STATE_CODES[stateCode]) {
    throw new DomainError('Select your state (needed to work out where supplies go).');
  }
  c.db.company = { ...next, name: next.name.trim(), gstin, stateCode, pan };
  audit(c, 'company.updated', 'company', 'company', `${c.db.company.name} · ${gstin ? `GSTIN ${gstin}` : `not GST-registered, state ${stateCode}`}`);
}

// ───────────────────────── users & sign-in ─────────────────────────

const ROLE_RANK: Record<Role, number> = { super_admin: 4, admin: 3, manager: 2, salesperson: 1, counter: 1 };
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

/** Browser-only password hashing: salted SHA-256, iterated. The API will use argon2id. */
export function hashPassword(password: string, salt: string): string {
  let h = sha256(`${salt}:${password}`);
  for (let i = 0; i < 2000; i++) h = sha256(`${salt}:${h}`);
  return h;
}

const newSalt = () => uid().replace(/-/g, '');

/** A login ID is either an email address or a simple user name. Stored lower-case. */
export function isValidLoginId(id: string): boolean {
  if (id.length < 3 || id.length > 64) return false;
  if (id.includes('@')) return /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(id);
  return /^[a-z0-9._-]+$/.test(id);
}

export interface NewUserInput { name: string; username: string; role: Role; title: string; password: string; pin: string }

const ROLE_TITLE: Record<Role, string> = { super_admin: 'Super Admin', admin: 'Admin', manager: 'Manager', salesperson: 'Salesperson', counter: 'Billing Counter' };

function makeUser(db: DB, a: NewUserInput, now: Date, createdBy?: string): User {
  if (!a.name.trim()) throw new DomainError('Name is required.');
  const username = a.username.trim().toLowerCase();
  if (!isValidLoginId(username)) throw new DomainError('Login ID must be an email address (e.g. name@company.com) or 3–64 letters, numbers, dot, dash or underscore.');
  if (db.users.some((u) => u.username === username)) throw new DomainError(`Login ID "${username}" is already taken.`);
  if (a.password.length < 8) throw new DomainError('Password must be at least 8 characters.');
  if (!/^\d{4}$/.test(a.pin)) throw new DomainError('PIN must be 4 digits.');
  if (db.users.some((u) => u.pin === a.pin)) throw new DomainError('Another user already has this PIN.');
  const salt = newSalt();
  return {
    id: uid(), name: a.name.trim(), username, role: a.role, title: a.title.trim() || ROLE_TITLE[a.role], pin: a.pin,
    salt, passwordHash: hashPassword(a.password, salt), active: true, failedLogins: 0, createdAt: now.toISOString(), createdBy,
  };
}

/** First run only: the very first account is always a Super Admin, created by the person setting up the system. */
export function createFirstSuperAdmin(db: DB, a: Omit<NewUserInput, 'role' | 'title'>, now: Date): User {
  if (db.users.length) throw new DomainError('A Super Admin already exists. Sign in instead.');
  const u = makeUser(db, { ...a, role: 'super_admin', title: 'Super Admin' }, now);
  u.lastLoginAt = now.toISOString(); // signed in straight after creation
  db.users.push(u);
  audit({ db, user: u, now }, 'user.created', 'user', u.id, `First Super Admin "${u.username}" created`);
  return u;
}

/** Checks a login. Failed attempts are counted and lock the account; the caller saves `db` either way. */
export function authenticate(db: DB, username: string, password: string, now: Date): User {
  const u = db.users.find((x) => x.username === username.trim().toLowerCase());
  if (!u) throw new DomainError('Login ID or password is wrong.');
  const ctx = { db, user: u, now };
  if (!u.active) throw new DomainError('This account is deactivated. Ask your Super Admin.');
  if (u.lockedUntil && new Date(u.lockedUntil) > now) {
    throw new DomainError(`Too many wrong attempts. Try again after ${new Date(u.lockedUntil).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}.`);
  }
  if (hashPassword(password, u.salt) !== u.passwordHash) {
    u.failedLogins += 1;
    if (u.failedLogins >= MAX_FAILED) {
      u.lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString();
      u.failedLogins = 0;
      audit(ctx, 'auth.locked', 'user', u.id, `${u.username} locked for ${LOCK_MINUTES} min after ${MAX_FAILED} failed logins`);
      emit(ctx, 'anomaly.detected', 'user', u.id, { kind: 'login_lockout', username: u.username });
      throw new DomainError(`Too many wrong attempts. Account locked for ${LOCK_MINUTES} minutes.`);
    }
    audit(ctx, 'auth.failed', 'user', u.id, `Failed login for ${u.username} (${u.failedLogins}/${MAX_FAILED})`);
    throw new DomainError(`Login ID or password is wrong. ${MAX_FAILED - u.failedLogins} attempt(s) left before lock.`);
  }
  u.failedLogins = 0;
  u.lockedUntil = undefined;
  u.lastLoginAt = now.toISOString();
  audit(ctx, 'auth.login', 'user', u.id, `${u.username} signed in`);
  return u;
}

function assertCanManageRole(c: Ctx, role: Role) {
  assertCan(c, 'settings.manage');
  if (role === 'super_admin' && c.user.role !== 'super_admin') throw new DomainError('Only a Super Admin can create or change Super Admin accounts.');
  if (ROLE_RANK[role] > ROLE_RANK[c.user.role]) throw new DomainError('You cannot give a role higher than your own.');
}

const activeSuperAdmins = (db: DB) => db.users.filter((u) => u.role === 'super_admin' && u.active);

export function createUser(c: Ctx, a: NewUserInput): User {
  assertCanManageRole(c, a.role);
  const u = makeUser(c.db, a, c.now, c.user.id);
  c.db.users.push(u);
  audit(c, 'user.created', 'user', u.id, `${u.name} (${u.username}) created as ${ROLE_TITLE[u.role]}`);
  return u;
}

export function updateUser(c: Ctx, id: string, a: { name?: string; pin?: string; title?: string; role?: Role }) {
  assertCan(c, 'settings.manage');
  const u = c.db.users.find((x) => x.id === id);
  if (!u) throw new DomainError('User not found');
  if (u.role === 'super_admin' && c.user.role !== 'super_admin') throw new DomainError('Only a Super Admin can change a Super Admin account.');
  if (a.role && a.role !== u.role) {
    assertCanManageRole(c, a.role);
    if (u.role === 'super_admin' && activeSuperAdmins(c.db).length <= 1) throw new DomainError('This is the only Super Admin. Create another Super Admin first.');
  }
  if (a.name !== undefined && !a.name.trim()) throw new DomainError('Name cannot be empty.');
  if (a.pin !== undefined && !/^\d{4}$/.test(a.pin)) throw new DomainError('PIN must be 4 digits.');
  if (a.pin && c.db.users.some((x) => x.id !== id && x.pin === a.pin)) throw new DomainError('Another user already has this PIN.');
  const changed = (Object.keys(a) as (keyof typeof a)[]).filter((k) => a[k] !== undefined && a[k] !== u[k]);
  Object.assign(u, { ...a, name: a.name?.trim() ?? u.name });
  audit(c, 'user.updated', 'user', id, `${u.name}: ${changed.map((k) => (k === 'pin' ? 'PIN changed' : k)).join(', ') || 'no change'}`);
}

export function setUserActive(c: Ctx, id: string, active: boolean) {
  assertCan(c, 'settings.manage');
  const u = c.db.users.find((x) => x.id === id);
  if (!u) throw new DomainError('User not found');
  if (u.id === c.user.id) throw new DomainError('You cannot deactivate your own account.');
  if (u.role === 'super_admin' && c.user.role !== 'super_admin') throw new DomainError('Only a Super Admin can deactivate a Super Admin.');
  if (!active && u.role === 'super_admin' && activeSuperAdmins(c.db).length <= 1) throw new DomainError('At least one active Super Admin is required.');
  u.active = active;
  audit(c, active ? 'user.activated' : 'user.deactivated', 'user', id, `${u.name} ${active ? 'activated' : 'deactivated'}`);
}

export function resetUserPassword(c: Ctx, id: string, password: string) {
  assertCan(c, 'settings.manage');
  const u = c.db.users.find((x) => x.id === id);
  if (!u) throw new DomainError('User not found');
  if (u.role === 'super_admin' && c.user.role !== 'super_admin') throw new DomainError('Only a Super Admin can reset a Super Admin password.');
  if (password.length < 8) throw new DomainError('Password must be at least 8 characters.');
  u.salt = newSalt();
  u.passwordHash = hashPassword(password, u.salt);
  u.failedLogins = 0;
  u.lockedUntil = undefined;
  audit(c, 'user.password_reset', 'user', id, `Password reset for ${u.username}`);
}

export function changeOwnPassword(c: Ctx, current: string, next: string) {
  const u = c.db.users.find((x) => x.id === c.user.id)!;
  if (hashPassword(current, u.salt) !== u.passwordHash) throw new DomainError('Current password is wrong.');
  if (next.length < 8) throw new DomainError('New password must be at least 8 characters.');
  u.salt = newSalt();
  u.passwordHash = hashPassword(next, u.salt);
  audit(c, 'user.password_changed', 'user', u.id, `${u.username} changed their password`);
}
