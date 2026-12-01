import type { Role } from '@/lib/rbac';

/** Money and quantities are decimal strings — never JS floats. */
export type Money = string;
export type Qty = string;

export interface User {
  id: string; name: string; role: Role; pin: string; title: string;
  /** Login ID, stored lower-case. */
  username: string;
  /** Salted, iterated SHA-256 (browser-only stand-in; the API will use argon2id). */
  passwordHash: string; salt: string;
  active: boolean; failedLogins: number; lockedUntil?: string; lastLoginAt?: string; createdAt: string; createdBy?: string;
}

export interface Company {
  name: string; gstin: string; stateCode: string; pan: string; address: string;
  plant: string; warehouse: string; counter: string;
}

export type ItemType = 'RM' | 'SFG' | 'FG' | 'CONSUMABLE' | 'SERVICE';
export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  RM: 'Raw material', SFG: 'Semi-finished', FG: 'Finished good', CONSUMABLE: 'Consumable', SERVICE: 'Service',
};

export interface Item {
  id: string; code: string; name: string; type: ItemType; hsn: string; gstRate: string; uom: string;
  reorderLevel: Qty; stdCost: Money; salePrice: Money; barcode: string; batchTracked: boolean; aliases: string[];
}

export interface Party {
  id: string; kind: 'vendor' | 'customer'; name: string; gstin?: string; stateCode: string; city: string;
  phone: string; email?: string; whatsappOptIn: boolean;
  creditLimit?: Money; creditDays?: number; salespersonId?: string; leadTimeDays?: number; msme?: boolean;
}

export interface HistoryEntry { at: string; by: string; action: string; note?: string }

export type PRStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected' | 'Converted to PO';
export interface PR {
  id: string; no: string; status: PRStatus; lines: { itemId: string; qty: Qty }[]; reason: string;
  estValue: Money; createdBy: string; createdAt: string; history: HistoryEntry[]; poId?: string;
}

export type POStatus = 'Draft' | 'Pending approval' | 'Approved' | 'Sent' | 'Vendor confirmed' | 'Partially received' | 'Closed' | 'Rejected' | 'Cancelled';
export interface POLine { itemId: string; qty: Qty; rate: Money; gstRate: string; receivedQty: Qty }
export interface MessageLog { channel: 'WhatsApp' | 'Email'; to: string; status: string; at: string; mock: boolean }
export interface PO {
  id: string; no: string; vendorId: string; status: POStatus; lines: POLine[]; intraState: boolean;
  taxable: Money; tax: Money; grandTotal: Money; expectedDate: string; createdBy: string; createdAt: string;
  history: HistoryEntry[]; prIds: string[]; rateFlags: string[]; messages: MessageLog[];
}

export type GRNStatus = 'QC pending' | 'Accepted' | 'Partially accepted' | 'Rejected';
export interface GRNLine { itemId: string; qty: Qty; rate: Money; lot?: string; accepted: Qty; rejected: Qty }
export interface GRN {
  id: string; no: string; poId: string; vendorId: string; lines: GRNLine[]; status: GRNStatus;
  createdBy: string; createdAt: string; history: HistoryEntry[];
}

export type Location = 'MAIN' | 'QC';
export type MovementType = 'OPENING' | 'GRN_TO_QC' | 'QC_ACCEPT' | 'QC_REJECT' | 'ISSUE_TO_WO' | 'FG_RECEIPT' | 'SALE';
export interface Movement {
  id: string; seq: number; at: string; itemId: string; location: Location; qty: Qty; rate: Money;
  type: MovementType; ref: string; refId: string; by: string;
}

export interface BOM { itemId: string; version: number; lines: { itemId: string; qty: Qty }[] }

export type WOStatus = 'Planned' | 'Released' | 'In progress' | 'Completed' | 'Closed';
export interface WO {
  id: string; no: string; itemId: string; qty: Qty; status: WOStatus; goodQty: Qty; rejectQty: Qty;
  dueDate: string; createdBy: string; createdAt: string; history: HistoryEntry[]; running: boolean;
  runStartedAt?: string; runMinutes: number; downtime: { reason: string; at: string }[]; issuedValue: Money;
  rejectReasons: { reason: string; qty: Qty }[];
}

export type LeadStage = 'New' | 'Contacted' | 'Quoted' | 'Won' | 'Lost';
export interface Lead {
  id: string; name: string; company: string; phone: string; value: Money; stage: LeadStage; ownerId: string;
  nextFollowUp: string; createdAt: string; source: string;
}

export type SOStatus = 'Pending approval' | 'Confirmed' | 'Invoiced' | 'Rejected';
export interface SOLine { itemId: string; qty: Qty; rate: Money; gstRate: string; discountPct: string }
export interface SO {
  id: string; no: string; customerId: string; lines: SOLine[]; status: SOStatus; intraState: boolean;
  taxable: Money; tax: Money; grandTotal: Money; createdBy: string; createdAt: string; history: HistoryEntry[];
  invoiceId?: string; approvalReasons: string[];
}

export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank' | 'Credit';
export interface Payment { mode: PaymentMode; amount: Money; ref?: string; at: string }

export interface InvoiceLine {
  itemId: string; name: string; hsn: string; uom: string; qty: Qty; rate: Money; gstRate: string; discountPct: string;
  taxable: Money; cgst: Money; sgst: Money; igst: Money; total: Money;
}
export type InvoiceStatus = 'Finalized' | 'Partially paid' | 'Paid';
export interface Invoice {
  id: string; no: string; date: string; source: 'POS' | 'SO'; customerId: string | null; customerName: string;
  customerGstin?: string; posStateCode: string; intraState: boolean; lines: InvoiceLine[];
  taxable: Money; cgst: Money; sgst: Money; igst: Money; roundOff: Money; grandTotal: Money;
  payments: Payment[]; paid: Money; status: InvoiceStatus; shiftId?: string; soId?: string; createdBy: string;
  overrideBy?: string; messages: MessageLog[];
  /** Fixed at finalization. A Bill of Supply is issued when the company has no GSTIN (no GST charged). */
  docType?: 'Tax invoice' | 'Bill of supply';
}

export type ShiftStatus = 'Open' | 'Variance pending' | 'Closed';
export interface Shift {
  id: string; counter: string; openedBy: string; openedAt: string; openingCash: Money; status: ShiftStatus;
  closedAt?: string; expectedCash?: Money; countedCash?: Money; variance?: Money; approvedBy?: string;
}

export interface VoucherLine { account: string; dr: Money; cr: Money }
export interface Voucher {
  id: string; no: string; date: string; type: 'Sales' | 'Purchase' | 'Journal' | 'Receipt' | 'Stock' | 'Opening';
  narration: string; ref: string; lines: VoucherLine[];
}

export interface AuditEntry {
  seq: number; at: string; userId: string; action: string; entity: string; entityId: string;
  summary: string; prevHash: string; hash: string;
}

export interface OutboxEvent {
  id: string; at: string; type: string; aggregate: string; aggregateId: string;
  payload: Record<string, unknown>; status: 'Processed (local)'; consumers: string[];
}

export interface ComplianceRule {
  id: string; key: string; label: string; value: string; effectiveFrom: string; source: string;
  verified: boolean; createdBy: string; createdAt: string;
}

export interface Settings {
  poApprovalLimit: Money;
  prAutoApproveLimit: Money;
  rateAnomalyPct: string;
  overReceiptTolerancePct: string;
  discountLimitPct: Record<string, string>;
  lockedThrough: string | null; // YYYY-MM-DD; postings on or before are rejected
}

export interface GstSignoff { period: string; type: 'GSTR-1' | 'GSTR-3B'; by: string; at: string; summary: string }

export interface DB {
  schemaVersion: 1;
  /** True only when the sample dataset is loaded (shown on the sign-in screen). */
  isSample?: boolean;
  company: Company;
  users: User[];
  items: Item[];
  parties: Party[];
  boms: BOM[];
  prs: PR[];
  pos: PO[];
  grns: GRN[];
  movements: Movement[];
  wos: WO[];
  leads: Lead[];
  sos: SO[];
  invoices: Invoice[];
  shifts: Shift[];
  vouchers: Voucher[];
  audit: AuditEntry[];
  outbox: OutboxEvent[];
  compliance: ComplianceRule[];
  settings: Settings;
  series: Record<string, number>;
  gstSignoffs: GstSignoff[];
}

export type AccountGroup = 'Assets' | 'Liabilities' | 'Equity' | 'Income' | 'Expenses';
export const ACCOUNTS: { name: string; group: AccountGroup }[] = [
  { name: 'Cash', group: 'Assets' },
  { name: 'Bank', group: 'Assets' },
  { name: 'UPI Clearing', group: 'Assets' },
  { name: 'Card Clearing', group: 'Assets' },
  { name: 'Accounts Receivable', group: 'Assets' },
  { name: 'Inventory – Raw Material', group: 'Assets' },
  { name: 'Inventory – Finished Goods', group: 'Assets' },
  { name: 'Work in Progress', group: 'Assets' },
  { name: 'Input CGST', group: 'Assets' },
  { name: 'Input SGST', group: 'Assets' },
  { name: 'Input IGST', group: 'Assets' },
  { name: 'GRN Clearing (Received Not Invoiced)', group: 'Liabilities' },
  { name: 'Accounts Payable', group: 'Liabilities' },
  { name: 'Output CGST', group: 'Liabilities' },
  { name: 'Output SGST', group: 'Liabilities' },
  { name: 'Output IGST', group: 'Liabilities' },
  { name: 'Opening Balance Equity', group: 'Equity' },
  { name: 'Sales', group: 'Income' },
  { name: 'Round Off', group: 'Expenses' },
  { name: 'Cost of Goods Sold', group: 'Expenses' },
  { name: 'Production Variance', group: 'Expenses' },
  { name: 'Cash Short/Over', group: 'Expenses' },
];
