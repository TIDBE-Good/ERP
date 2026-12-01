import { Component, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { AuthGate } from '@/components/AuthGate';
import { Button, Card, EmptyState } from '@/components/ui';
import { useCan, useStore } from '@/store/store';
import type { Permission } from '@/lib/rbac';
import Dashboard from '@/pages/Dashboard';
import Approvals from '@/pages/Approvals';
import { PRList, POList, PONew, PODetail, GRNList, ReceiveWizard, Vendors } from '@/pages/Buy';
import { Items, StockLedger } from '@/pages/Stock';
import { WOList, WODetail } from '@/pages/Make';
import Floor from '@/pages/Floor';
import { Leads, SalesOrders, Customers } from '@/pages/Sell';
import POS from '@/pages/POS';
import { Invoices, InvoiceDetail, Shifts } from '@/pages/Bill';
import { Receivables, Vouchers, TrialBalance } from '@/pages/Money';
import { GstReturns, ComplianceRules, GstinChecker } from '@/pages/Gst';
import Quality from '@/pages/Quality';
import Reports from '@/pages/Reports';
import { SettingsPage, AuditLedger, EventOutbox } from '@/pages/Settings';

/** Full-screen surfaces (POS, kiosk) need a set-up company; otherwise go to setup. */
function NeedsCompany({ children }: { children: ReactNode }) {
  const ready = useStore((s) => !!s.db.company.name);
  return ready ? <>{children}</> : <Navigate to="/app" replace />;
}

function Guard({ perm, children }: { perm: Permission; children: ReactNode }) {
  const can = useCan();
  if (!can(perm)) {
    return (
      <Card>
        <EmptyState icon={<ShieldAlert className="h-6 w-6" />} title="You don't have access to this screen"
          body={`Your role doesn't include the "${perm}" permission. The same check runs on every action, not just on this screen.`}
          action={<Link to="/app"><Button variant="secondary">Back to home</Button></Link>} />
      </Card>
    );
  }
  return <>{children}</>;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[ui error]', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <Card className="max-w-lg p-6">
          <h1 className="text-lg font-semibold text-slate-900">Something went wrong on this screen</h1>
          <p className="mt-2 text-sm text-slate-600">{this.state.error.message}</p>
          <p className="mt-2 text-sm text-slate-500">If this keeps happening, the data saved in this browser may be damaged. Erasing it starts fresh (all records and users are deleted).</p>
          <div className="mt-4 flex gap-2">
            <Button onClick={() => { this.setState({ error: null }); location.reload(); }}>Reload</Button>
            <Button variant="secondary" onClick={() => { if (confirm('Erase all data stored in this browser, including every user?')) { useStore.getState().eraseAll(); this.setState({ error: null }); location.assign('/app'); } }}>Erase local data</Button>
          </div>
        </Card>
      </div>
    );
  }
}

const NotFound = () => (
  <Card><EmptyState title="Page not found" action={<Link to="/app"><Button variant="secondary">Go home</Button></Link>} /></Card>
);

export default function App() {
  return (
    <ErrorBoundary>
      <AuthGate>
      <Routes>
        <Route path="/" element={<Navigate to="/app" replace />} />
        <Route path="/pos" element={<NeedsCompany><Guard perm="pos.bill"><POS /></Guard></NeedsCompany>} />
        <Route path="/floor" element={<NeedsCompany><Guard perm="floor.report"><Floor /></Guard></NeedsCompany>} />
        <Route path="/app" element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="approvals" element={<Guard perm="approvals.view"><Approvals /></Guard>} />
          <Route path="buy/requests" element={<Guard perm="purchase.view"><PRList /></Guard>} />
          <Route path="buy/orders" element={<Guard perm="purchase.view"><POList /></Guard>} />
          <Route path="buy/orders/new" element={<Guard perm="po.create"><PONew /></Guard>} />
          <Route path="buy/orders/:id" element={<Guard perm="purchase.view"><PODetail /></Guard>} />
          <Route path="buy/receipts" element={<Guard perm="purchase.view"><GRNList /></Guard>} />
          <Route path="buy/receive" element={<Guard perm="grn.create"><ReceiveWizard /></Guard>} />
          <Route path="buy/vendors" element={<Guard perm="purchase.view"><Vendors /></Guard>} />
          <Route path="stock/items" element={<Guard perm="stock.view"><Items /></Guard>} />
          <Route path="stock/ledger" element={<Guard perm="stock.view"><StockLedger /></Guard>} />
          <Route path="make/orders" element={<Guard perm="wo.view"><WOList /></Guard>} />
          <Route path="make/orders/:id" element={<Guard perm="wo.view"><WODetail /></Guard>} />
          <Route path="sell/leads" element={<Guard perm="lead.manage"><Leads /></Guard>} />
          <Route path="sell/orders" element={<Guard perm="sales.view"><SalesOrders /></Guard>} />
          <Route path="sell/customers" element={<Guard perm="customer.view"><Customers /></Guard>} />
          <Route path="bill/invoices" element={<Guard perm="invoice.view"><Invoices /></Guard>} />
          <Route path="bill/invoices/:id" element={<Guard perm="invoice.view"><InvoiceDetail /></Guard>} />
          <Route path="bill/shifts" element={<Guard perm="pos.shift"><Shifts /></Guard>} />
          <Route path="money/receivables" element={<Guard perm="accounts.view"><Receivables /></Guard>} />
          <Route path="money/vouchers" element={<Guard perm="accounts.view"><Vouchers /></Guard>} />
          <Route path="money/trial-balance" element={<Guard perm="accounts.view"><TrialBalance /></Guard>} />
          <Route path="gst" element={<Guard perm="gst.view"><GstReturns /></Guard>} />
          <Route path="gst/rules" element={<Guard perm="gst.view"><ComplianceRules /></Guard>} />
          <Route path="gst/gstin" element={<Guard perm="gst.view"><GstinChecker /></Guard>} />
          <Route path="quality" element={<Guard perm="quality.view"><Quality /></Guard>} />
          <Route path="reports" element={<Guard perm="reports.view"><Reports /></Guard>} />
          <Route path="settings" element={<Guard perm="settings.view"><SettingsPage /></Guard>} />
          <Route path="settings/audit" element={<Guard perm="audit.view"><AuditLedger /></Guard>} />
          <Route path="settings/events" element={<Guard perm="outbox.view"><EventOutbox /></Guard>} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
      </AuthGate>
    </ErrorBoundary>
  );
}
