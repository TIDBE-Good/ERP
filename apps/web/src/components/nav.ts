import {
  BadgeIndianRupee, BarChart3, Boxes, ClipboardCheck, Factory, Home, Landmark, Receipt, Settings, ShoppingCart, Users,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@/lib/rbac';

export interface NavLink { to: string; label: string; simple?: string; perm: Permission; end?: boolean }
export interface NavGroup { label: string; icon: LucideIcon; links: NavLink[] }

export const NAV: NavGroup[] = [
  { label: 'Home', icon: Home, links: [
    { to: '/app', label: 'Dashboard', simple: 'Home', perm: 'dashboard.view', end: true },
    { to: '/app/approvals', label: 'Approval inbox', simple: 'Things to approve', perm: 'approvals.view' },
  ] },
  { label: 'Buy', icon: ShoppingCart, links: [
    { to: '/app/buy/requests', label: 'Purchase requisitions', simple: 'Requests to buy', perm: 'purchase.view' },
    { to: '/app/buy/orders', label: 'Purchase orders', simple: 'Orders to suppliers', perm: 'purchase.view' },
    { to: '/app/buy/receipts', label: 'Goods receipts (GRN)', simple: 'Materials received', perm: 'purchase.view' },
    { to: '/app/buy/vendors', label: 'Vendors', simple: 'Suppliers', perm: 'purchase.view' },
  ] },
  { label: 'Stock', icon: Boxes, links: [
    { to: '/app/stock/items', label: 'Items & stock', simple: 'Stock check', perm: 'stock.view' },
    { to: '/app/stock/ledger', label: 'Stock ledger', simple: 'Stock movements', perm: 'stock.view' },
  ] },
  { label: 'Make', icon: Factory, links: [
    { to: '/app/make/orders', label: 'Work orders', simple: 'Production jobs', perm: 'wo.view' },
    { to: '/floor', label: 'Shop-floor kiosk', simple: 'Shop floor', perm: 'floor.report' },
  ] },
  { label: 'Sell', icon: Users, links: [
    { to: '/app/sell/leads', label: 'Leads pipeline', simple: 'Leads', perm: 'lead.manage' },
    { to: '/app/sell/orders', label: 'Sales orders', simple: 'Customer orders', perm: 'sales.view' },
    { to: '/app/sell/customers', label: 'Customers', perm: 'customer.view' },
  ] },
  { label: 'Bill', icon: Receipt, links: [
    { to: '/pos', label: 'Billing counter', simple: 'Make a bill', perm: 'pos.bill' },
    { to: '/app/bill/invoices', label: 'Invoices', simple: 'Bills', perm: 'invoice.view' },
    { to: '/app/bill/shifts', label: 'Shifts', perm: 'pos.shift' },
  ] },
  { label: 'Money', icon: Landmark, links: [
    { to: '/app/money/receivables', label: 'Receivables', simple: 'Money to collect', perm: 'accounts.view' },
    { to: '/app/money/vouchers', label: 'Day book', perm: 'accounts.view' },
    { to: '/app/money/trial-balance', label: 'Trial balance & P&L', perm: 'accounts.view' },
  ] },
  { label: 'GST', icon: BadgeIndianRupee, links: [
    { to: '/app/gst', label: 'GST returns', perm: 'gst.view', end: true },
    { to: '/app/gst/rules', label: 'Compliance rules', perm: 'gst.view' },
    { to: '/app/gst/gstin', label: 'GSTIN checker', perm: 'gst.view' },
  ] },
  { label: 'Quality', icon: ClipboardCheck, links: [
    { to: '/app/quality', label: 'QC queue', simple: 'Quality check', perm: 'quality.view' },
  ] },
  { label: 'Reports', icon: BarChart3, links: [
    { to: '/app/reports', label: 'Report centre', simple: 'Reports', perm: 'reports.view' },
  ] },
  { label: 'Settings', icon: Settings, links: [
    { to: '/app/settings', label: 'Company & settings', perm: 'settings.view', end: true },
    { to: '/app/settings/audit', label: 'Audit ledger', perm: 'audit.view' },
    { to: '/app/settings/events', label: 'Event outbox', perm: 'outbox.view' },
  ] },
];

