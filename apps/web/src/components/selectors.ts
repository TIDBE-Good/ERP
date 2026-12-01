import { useMemo } from 'react';
import { D } from '@erp/gst-rules';
import { useDb, useUser } from '@/store/store';
import { can } from '@/lib/rbac';
import { findParty, findItem, lowStockItems } from '@/domain/engine';
import type { DB, User } from '@/domain/types';
import { inr } from '@/lib/format';

export interface ApprovalItem { kind: 'PR' | 'PO' | 'SO' | 'Shift variance'; id: string; no: string; title: string; amount: string; createdBy: string; createdAt: string; reasons: string[]; ownDoc: boolean; to: string }

export function pendingApprovals(db: DB, user: User): ApprovalItem[] {
  const out: ApprovalItem[] = [];
  if (can(user.role, 'pr.approve')) for (const p of db.prs.filter((x) => x.status === 'Submitted')) {
    out.push({ kind: 'PR', id: p.id, no: p.no, title: p.lines.map((l) => `${l.qty} ${findItem(db, l.itemId)?.uom} ${findItem(db, l.itemId)?.name}`).join(', '),
      amount: p.estValue, createdBy: p.createdBy, createdAt: p.createdAt, reasons: [`Est. value above auto-approve limit ${inr(db.settings.prAutoApproveLimit, { decimals: 0 })}`, p.reason].filter(Boolean), ownDoc: p.createdBy === user.id, to: '/app/buy/requests' });
  }
  if (can(user.role, 'po.approve')) for (const p of db.pos.filter((x) => x.status === 'Pending approval')) {
    out.push({ kind: 'PO', id: p.id, no: p.no, title: `${findParty(db, p.vendorId)?.name} — ${p.lines.map((l) => `${l.qty} ${findItem(db, l.itemId)?.uom} ${findItem(db, l.itemId)?.name} @ ₹${l.rate}`).join(', ')}`,
      amount: p.grandTotal, createdBy: p.createdBy, createdAt: p.createdAt, reasons: [`Above PO limit ${inr(db.settings.poApprovalLimit, { decimals: 0 })}`, ...p.rateFlags], ownDoc: p.createdBy === user.id, to: `/app/buy/orders/${p.id}` });
  }
  if (can(user.role, 'so.approve')) for (const s of db.sos.filter((x) => x.status === 'Pending approval')) {
    out.push({ kind: 'SO', id: s.id, no: s.no, title: `${findParty(db, s.customerId)?.name} — ${s.lines.map((l) => `${l.qty} × ${findItem(db, l.itemId)?.name}${D(l.discountPct).gt(0) ? ` (${l.discountPct}% off)` : ''}`).join(', ')}`,
      amount: s.grandTotal, createdBy: s.createdBy, createdAt: s.createdAt, reasons: s.approvalReasons, ownDoc: s.createdBy === user.id, to: '/app/sell/orders' });
  }
  if (can(user.role, 'pos.shift_variance_approve')) for (const s of db.shifts.filter((x) => x.status === 'Variance pending')) {
    out.push({ kind: 'Shift variance', id: s.id, no: `Shift ${s.counter}`, title: `Counted ${inr(s.countedCash)} vs expected ${inr(s.expectedCash)}`,
      amount: s.variance!, createdBy: s.openedBy, createdAt: s.closedAt!, reasons: ['Cash count differs from system total'], ownDoc: s.openedBy === user.id, to: '/app/bill/shifts' });
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function usePendingApprovals() {
  const db = useDb();
  const user = useUser();
  return useMemo(() => pendingApprovals(db, user).filter((a) => !a.ownDoc), [db, user]);
}

export function useNotifications() {
  const db = useDb();
  const user = useUser();
  return useMemo(() => {
    const n: { title: string; body: string; to: string }[] = [];
    const appr = pendingApprovals(db, user).filter((a) => !a.ownDoc);
    if (appr.length) n.push({ title: `${appr.length} waiting for your approval`, body: appr.slice(0, 2).map((a) => a.no).join(', '), to: '/app/approvals' });
    if (can(user.role, 'qc.decide')) {
      const qc = db.grns.filter((g) => g.status === 'QC pending');
      if (qc.length) n.push({ title: `${qc.length} receipt(s) waiting for QC`, body: qc.map((g) => g.no).join(', '), to: '/app/quality' });
    }
    if (can(user.role, 'purchase.view')) {
      const low = lowStockItems(db);
      if (low.length) n.push({ title: `${low.length} items at or below reorder level`, body: low.slice(0, 3).map((i) => i.name).join(', '), to: '/app/stock/items?filter=low' });
      const today = new Date().toISOString().slice(0, 10);
      const overdue = db.pos.filter((p) => ['Approved', 'Sent', 'Vendor confirmed', 'Partially received'].includes(p.status) && p.expectedDate < today);
      if (overdue.length) n.push({ title: `${overdue.length} overdue purchase order(s)`, body: overdue.map((p) => p.no).join(', '), to: '/app/buy/orders' });
    }
    return n;
  }, [db, user]);
}
