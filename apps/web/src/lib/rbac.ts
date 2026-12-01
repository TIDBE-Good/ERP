export type Role = 'super_admin' | 'admin' | 'manager' | 'salesperson' | 'counter';

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  manager: 'Manager',
  salesperson: 'Salesperson',
  counter: 'Billing Counter',
};

export type Permission =
  | 'dashboard.view' | 'approvals.view'
  | 'purchase.view' | 'pr.create' | 'pr.approve' | 'po.create' | 'po.approve' | 'po.send'
  | 'grn.create' | 'qc.decide'
  | 'stock.view' | 'item.view_cost'
  | 'wo.view' | 'wo.create' | 'wo.release' | 'floor.report'
  | 'sales.view' | 'lead.manage' | 'so.create' | 'so.approve' | 'customer.view'
  | 'pos.bill' | 'pos.shift' | 'pos.shift_variance_approve' | 'invoice.view'
  | 'accounts.view' | 'receipt.record'
  | 'gst.view' | 'gst.signoff' | 'compliance.edit'
  | 'quality.view' | 'reports.view'
  | 'settings.view' | 'settings.manage' | 'audit.view' | 'outbox.view';

const ALL: Permission[] = [
  'dashboard.view', 'approvals.view', 'purchase.view', 'pr.create', 'pr.approve', 'po.create', 'po.approve', 'po.send',
  'grn.create', 'qc.decide', 'stock.view', 'item.view_cost', 'wo.view', 'wo.create', 'wo.release', 'floor.report',
  'sales.view', 'lead.manage', 'so.create', 'so.approve', 'customer.view', 'pos.bill', 'pos.shift', 'pos.shift_variance_approve',
  'invoice.view', 'accounts.view', 'receipt.record', 'gst.view', 'gst.signoff', 'compliance.edit', 'quality.view', 'reports.view',
  'settings.view', 'settings.manage', 'audit.view', 'outbox.view',
];

const MATRIX: Record<Role, Permission[]> = {
  super_admin: ALL,
  admin: ALL.filter((p) => p !== 'compliance.edit'),
  manager: [
    'dashboard.view', 'approvals.view', 'purchase.view', 'pr.create', 'pr.approve', 'po.create', 'po.approve', 'po.send',
    'grn.create', 'qc.decide', 'stock.view', 'item.view_cost', 'wo.view', 'wo.create', 'wo.release', 'floor.report',
    'sales.view', 'lead.manage', 'so.create', 'so.approve', 'customer.view', 'pos.bill', 'pos.shift', 'pos.shift_variance_approve',
    'invoice.view', 'quality.view', 'reports.view', 'gst.view', 'settings.view',
  ],
  // Salesperson: no purchase, vendor or cost visibility (field masking)
  salesperson: ['dashboard.view', 'sales.view', 'lead.manage', 'so.create', 'customer.view', 'stock.view', 'invoice.view', 'reports.view'],
  // Counter: billing only; no purchase data, no base price edits
  counter: ['dashboard.view', 'pos.bill', 'pos.shift', 'invoice.view', 'stock.view', 'customer.view'],
};

export function can(role: Role, p: Permission): boolean {
  return MATRIX[role].includes(p);
}

export class PermissionError extends Error {
  constructor(public permission: Permission, role: Role) {
    super(`${ROLE_LABEL[role]} is not allowed to do this (needs "${permission}").`);
  }
}
