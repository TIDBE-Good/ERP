import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Boxes, ClipboardCheck, Factory, FileText, IndianRupee, Inbox, PackageCheck, Receipt, ShoppingCart, Sparkles, Table2, TrendingUp, Users, Wallet } from 'lucide-react';
import { D, sum } from '@erp/gst-rules';
import { useCan, useDb, useStore, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import { Button, Card, CardHeader, EmptyState, Stat, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { usePendingApprovals } from '@/components/selectors';
import { cn, fmtDate, inr, inrCompact, istDayKey, qty, timeAgo } from '@/lib/format';
import type { DB } from '@/domain/types';
import { useTheme } from '@/lib/theme';

const DAY = 86400000;

/** Chart colours per theme (dark steps chosen for the dark card surface, not an automatic flip). */
const CHART = {
  light: { bar: '#4338ca', grid: '#e2e8f0', axis: '#cbd5e1', tick: '#64748b', cursor: '#eef2ff' },
  dark: { bar: '#818cf8', grid: '#29354a', axis: '#3e4c63', tick: '#94a3b8', cursor: 'rgba(129, 140, 248, 0.12)' },
} as const;

function salesBetween(db: DB, from: number, to: number) {
  return db.invoices.filter((i) => { const t = new Date(i.date).getTime(); return t >= from && t < to; });
}

/** Rule-based insights computed from real records; each one cites what it used. */
function insights(db: DB, canCost: boolean) {
  const out: { tone: 'warn' | 'bad' | 'info' | 'good'; text: string; cite: string; to: string }[] = [];
  const now = Date.now();
  const cur = salesBetween(db, now - 7 * DAY, now + 1), prev = salesBetween(db, now - 14 * DAY, now - 7 * DAY);
  const cv = sum(cur.map((i) => i.grandTotal)), pv = sum(prev.map((i) => i.grandTotal));
  if (pv.gt(0)) {
    const ch = cv.minus(pv).dividedBy(pv).times(100).toDecimalPlaces(1);
    out.push({ tone: ch.gte(0) ? 'good' : 'warn', text: `Sales in the last 7 days are ${inrCompact(cv)}, ${ch.gte(0) ? 'up' : 'down'} ${ch.abs()}% from ${inrCompact(pv)} the week before.`, cite: `${cur.length} vs ${prev.length} finalized invoices`, to: '/app/bill/invoices' });
  }
  const low = E.lowStockItems(db);
  if (low.length) out.push({ tone: 'warn', text: `${low.length} item(s) at or below reorder level: ${low.map((i) => i.name).join(', ')}.`, cite: 'Available qty vs item reorder level', to: '/app/stock/items?filter=low' });
  const flagged = db.pos.filter((p) => p.rateFlags.length && p.status === 'Pending approval');
  if (canCost) for (const p of flagged) out.push({ tone: 'bad', text: `${p.no}: ${p.rateFlags[0]}.`, cite: 'PO lines of the last 90 days, anomaly threshold from settings', to: `/app/buy/orders/${p.id}` });
  const today = new Date().toISOString().slice(0, 10);
  const od = db.pos.filter((p) => E.isReceivable(p) && p.expectedDate < today);
  if (od.length && canCost) out.push({ tone: 'warn', text: `${od.length} purchase order(s) are past their delivery date (${od.map((p) => p.no).join(', ')}).`, cite: 'Expected date < today and not fully received', to: '/app/buy/orders' });
  const variance = db.shifts.filter((s) => s.variance && !D(s.variance).isZero());
  if (variance.length) out.push({ tone: 'info', text: `${variance.length} counter shift(s) closed with a cash variance in this period (${variance.map((s) => inr(s.variance)).join(', ')}).`, cite: 'Shift close: counted vs expected cash', to: '/app/bill/shifts' });
  return out;
}

export default function Dashboard() {
  useTitle('Dashboard');
  const mode = useStore((s) => s.mode);
  return mode === 'simple' ? <SimpleHome /> : <AdvancedHome />;
}

function SimpleHome() {
  const can = useCan();
  const user = useUser();
  const setAssistant = useStore((s) => s.setAssistant);
  const pending = usePendingApprovals();
  const tiles = [
    can('grn.create') && { to: '/app/buy/receive', icon: PackageCheck, title: 'Materials arrived', sub: 'Record goods from a supplier' },
    can('pos.bill') && { to: '/pos', icon: Receipt, title: 'Make a bill', sub: 'Billing counter' },
    can('floor.report') && { to: '/floor', icon: Factory, title: 'Shop floor', sub: 'Start a job, report production' },
    can('stock.view') && { to: '/app/stock/items', icon: Boxes, title: 'Stock check', sub: 'How much do we have?' },
    can('pr.create') && { to: '/app/buy/requests?new=1', icon: ShoppingCart, title: 'Request to buy', sub: 'Ask for material' },
    can('qc.decide') && { to: '/app/quality', icon: ClipboardCheck, title: 'Quality check', sub: 'Accept or reject received goods' },
    can('approvals.view') && { to: '/app/approvals', icon: Inbox, title: `Things to approve${pending.length ? ` (${pending.length})` : ''}`, sub: 'Orders and requests waiting for you' },
    can('so.create') && { to: '/app/sell/orders?new=1', icon: Users, title: 'Customer order', sub: 'Take a new order' },
  ].filter(Boolean) as { to: string; icon: typeof Boxes; title: string; sub: string }[];
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Namaste, {user.name.split(' ')[0]} 👋</h1>
      <p className="mt-1 text-lg text-slate-500">What do you want to do?</p>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map((t) => (
          <Link key={t.to} to={t.to} className="group flex min-h-[120px] items-center gap-5 rounded-2xl border border-slate-200 bg-surface p-6 shadow-sm transition hover:border-brand-300 hover:shadow-md">
            <span className="rounded-2xl bg-brand-50 p-4 text-brand-700 group-hover:bg-brand-100"><t.icon className="h-8 w-8" /></span>
            <span><span className="block text-xl font-semibold text-slate-900">{t.title}</span><span className="mt-1 block text-slate-500">{t.sub}</span></span>
          </Link>
        ))}
        <button onClick={() => setAssistant(true)} className="flex min-h-[120px] items-center gap-5 rounded-2xl border border-brand-200 bg-brand-50/50 p-6 text-left shadow-sm hover:border-brand-400">
          <span className="rounded-2xl bg-brand-700 p-4 text-white"><Sparkles className="h-8 w-8" /></span>
          <span><span className="block text-xl font-semibold text-slate-900">Ask AI</span><span className="mt-1 block text-slate-500">Type or speak in Hindi or English</span></span>
        </button>
      </div>
    </div>
  );
}

function AdvancedHome() {
  const db = useDb();
  const user = useUser();
  const can = useCan();
  const navigate = useNavigate();
  const pending = usePendingApprovals();
  const [showTable, setShowTable] = useState(false);
  const theme = useTheme();
  const cc = CHART[theme];

  const k = useMemo(() => {
    const now = Date.now();
    const cur = salesBetween(db, now - 7 * DAY, now + 1), prev = salesBetween(db, now - 14 * DAY, now - 7 * DAY);
    const cv = sum(cur.map((i) => i.grandTotal)), pv = sum(prev.map((i) => i.grandTotal));
    const recv = sum(db.invoices.map((i) => D(i.grandTotal).minus(i.paid)));
    const stockVal = sum(db.items.map((i) => E.stockValue(db, i.id)));
    const cash = E.accountBalance(db, 'Cash').plus(E.accountBalance(db, 'Bank')).plus(E.accountBalance(db, 'UPI Clearing'));
    const days = Array.from({ length: 14 }, (_, i) => {
      const key = istDayKey(new Date(now - (13 - i) * DAY));
      const inv = db.invoices.filter((x) => istDayKey(x.date) === key);
      return { key, label: fmtDate(`${key}T12:00:00+05:30`).slice(0, 6), sales: Number(sum(inv.map((x) => x.taxable)).toFixed(0)), count: inv.length };
    });
    return { cv, pv, cur, recv, stockVal, cash, days, change: pv.gt(0) ? cv.minus(pv).dividedBy(pv).times(100).toDecimalPlaces(1) : null };
  }, [db]);

  const ins = useMemo(() => insights(db, can('item.view_cost')), [db, can]);
  const low = E.lowStockItems(db);
  const activeWOs = db.wos.filter((w) => ['Released', 'In progress', 'Planned'].includes(w.status));
  const qcq = db.grns.filter((g) => g.status === 'QC pending');
  const myLeads = db.leads.filter((l) => l.ownerId === user.id && !['Won', 'Lost'].includes(l.stage));
  const todayKey = istDayKey(new Date());
  const followUps = myLeads.filter((l) => l.nextFollowUp <= todayKey);
  const shift = E.openShiftFor(db, db.company.counter);
  const shiftInv = shift ? db.invoices.filter((i) => i.shiftId === shift.id) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, {user.name.split(' ')[0]}</h1>
          <p className="mt-1 text-slate-500">{fmtDate(new Date())} · {db.company.name} · {db.company.plant}</p>
        </div>
        <div className="flex gap-2">
          {can('pos.bill') && <Button variant="secondary" icon={<Receipt className="h-4 w-4" />} onClick={() => navigate('/pos')}>New bill</Button>}
          {can('po.create') && <Button icon={<ShoppingCart className="h-4 w-4" />} onClick={() => navigate('/app/buy/orders/new')}>New PO</Button>}
          {user.role === 'salesperson' && <Button icon={<FileText className="h-4 w-4" />} onClick={() => navigate('/app/sell/orders?new=1')}>New sales order</Button>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {can('invoice.view') && <Stat label="Sales · last 7 days" value={inrCompact(k.cv)} icon={<TrendingUp className="h-5 w-5" />} to="/app/bill/invoices"
          sub={k.change !== null ? <span className={k.change.gte(0) ? 'text-emerald-700' : 'text-red-700'}>{k.change.gte(0) ? '▲' : '▼'} {k.change.abs().toString()}% vs previous 7 days</span> : `${k.cur.length} invoices`} />}
        {can('accounts.view') && <Stat label="Receivables" value={inrCompact(k.recv)} icon={<Wallet className="h-5 w-5" />} sub={`${db.invoices.filter((i) => D(i.paid).lt(i.grandTotal)).length} unpaid invoices`} to="/app/money/receivables" />}
        {can('accounts.view') && <Stat label="Cash, bank & UPI" value={inrCompact(k.cash)} icon={<IndianRupee className="h-5 w-5" />} sub="Ledger balance" to="/app/money/trial-balance" />}
        {can('item.view_cost') && <Stat label="Stock value" value={inrCompact(k.stockVal)} icon={<Boxes className="h-5 w-5" />} sub={`${low.length} low-stock items`} tone={low.length ? 'warn' : 'default'} to="/app/stock/items" />}
        {can('approvals.view') && !can('accounts.view') && <Stat label="Waiting for you" value={pending.length} icon={<Inbox className="h-5 w-5" />} sub="Approvals" tone={pending.length ? 'warn' : 'default'} to="/app/approvals" />}
        {user.role === 'salesperson' && <>
          <Stat label="My open pipeline" value={inrCompact(sum(myLeads.map((l) => l.value)))} icon={<Users className="h-5 w-5" />} sub={`${myLeads.length} open leads`} to="/app/sell/leads" />
          <Stat label="Follow-ups due" value={followUps.length} icon={<AlertTriangle className="h-5 w-5" />} tone={followUps.length ? 'warn' : 'default'} sub="Today or earlier" to="/app/sell/leads" />
          <Stat label="My orders" value={db.sos.filter((s) => s.createdBy === user.id).length} icon={<FileText className="h-5 w-5" />} sub={`${db.sos.filter((s) => s.createdBy === user.id && s.status === 'Pending approval').length} pending approval`} to="/app/sell/orders" />
        </>}
        {user.role === 'counter' && <>
          <Stat label="This shift" value={shift ? inrCompact(sum(shiftInv.map((i) => i.grandTotal))) : 'Closed'} icon={<Receipt className="h-5 w-5" />} sub={shift ? `${shiftInv.length} bills since ${fmtDate(shift.openedAt)}` : 'Open a shift to start billing'} to="/pos" />
        </>}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {can('invoice.view') && (
          <Card className="xl:col-span-2">
            <CardHeader title="Daily sales (taxable value)" subtitle="Last 14 days · from finalized invoices"
              actions={<Button size="sm" variant="ghost" icon={<Table2 className="h-4 w-4" />} onClick={() => setShowTable(!showTable)}>{showTable ? 'Chart' : 'Table'}</Button>} />
            <div className="p-4">
              {k.days.every((d) => d.count === 0) ? <EmptyState title="No sales yet" body="Finalize a bill at the billing counter and it shows up here." /> : showTable ? (
                <Table rowKey={(r) => r.key} rows={[...k.days].reverse()} columns={[
                  { key: 'd', header: 'Date', render: (r) => fmtDate(`${r.key}T12:00:00+05:30`) },
                  { key: 'c', header: 'Invoices', align: 'right', render: (r) => r.count },
                  { key: 's', header: 'Taxable value', align: 'right', render: (r) => inr(r.sales, { decimals: 0 }) },
                ]} />
              ) : (
                <div className="h-64" role="img" aria-label="Bar chart of daily sales for the last 14 days">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={k.days} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap={4}>
                      <CartesianGrid vertical={false} stroke={cc.grid} strokeDasharray="0" />
                      <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: cc.axis }} tick={{ fontSize: 12, fill: cc.tick }} interval={1} />
                      <YAxis tickLine={false} axisLine={false} width={56} tick={{ fontSize: 12, fill: cc.tick }} tickFormatter={(v: number) => inrCompact(v)} />
                      <Tooltip cursor={{ fill: cc.cursor }} content={({ active, payload }) => active && payload?.length ? (
                        <div className="rounded-lg border border-slate-200 bg-surface px-3 py-2 text-sm shadow-lg">
                          <p className="font-medium text-slate-900">{fmtDate(`${payload[0].payload.key}T12:00:00+05:30`)}</p>
                          <p className="text-slate-600">{inr(payload[0].payload.sales, { decimals: 0 })} · {payload[0].payload.count} invoices</p>
                        </div>) : null} />
                      <Bar dataKey="sales" fill={cc.bar} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </Card>
        )}

        <Card>
          <CardHeader title="AI insights" subtitle="Rule-based, computed from your records" icon={<Sparkles className="h-5 w-5" />} />
          <ul className="divide-y divide-slate-100">
            {ins.length === 0 && <li className="p-5 text-sm text-slate-500">Nothing unusual right now.</li>}
            {ins.map((i, n) => (
              <li key={n}>
                <Link to={i.to} className="block px-5 py-3 hover:bg-slate-50">
                  <p className="text-sm text-slate-800"><span className={cn('mr-1.5 inline-block h-2 w-2 rounded-full', i.tone === 'bad' ? 'bg-red-500' : i.tone === 'warn' ? 'bg-amber-500' : i.tone === 'good' ? 'bg-emerald-500' : 'bg-sky-500')} />{i.text}</p>
                  <p className="mt-0.5 text-xs text-slate-500">Data used: {i.cite}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {can('approvals.view') && (
          <Card>
            <CardHeader title="Waiting for your approval" actions={<Link to="/app/approvals" className="text-sm font-medium text-brand-700">Open inbox</Link>} />
            {pending.length === 0 ? <EmptyState title="Inbox zero" body="Nothing is waiting for you." /> : (
              <ul className="divide-y divide-slate-100">
                {pending.slice(0, 5).map((a) => (
                  <li key={a.id}><Link to={a.to} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                    <span className="min-w-0"><span className="block text-sm font-medium text-slate-900">{a.kind} {a.no}</span><span className="block truncate text-sm text-slate-500">{a.title}</span></span>
                    <span className="text-right"><span className="block text-sm font-medium tabular-nums">{inr(a.amount)}</span><span className="text-xs text-slate-500">{timeAgo(a.createdAt)}</span></span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {can('stock.view') && can('purchase.view') && (
          <Card>
            <CardHeader title="Low stock" subtitle="At or below reorder level" actions={<Link to="/app/stock/items?filter=low" className="text-sm font-medium text-brand-700">View all</Link>} />
            {low.length === 0 ? <EmptyState title="Stock levels are healthy" /> : (
              <Table rowKey={(r) => r.id} rows={low} columns={[
                { key: 'n', header: 'Item', render: (i) => <span className="font-medium text-slate-900">{i.name}</span> },
                { key: 'a', header: 'Available', align: 'right', render: (i) => qty(E.availableQty(db, i.id), i.uom) },
                { key: 'r', header: 'Reorder at', align: 'right', render: (i) => qty(i.reorderLevel, i.uom) },
                { key: 's', header: '', render: (i) => <StatusChip status={E.availableQty(db, i.id).lte(0) ? 'Out of stock' : 'Low stock'} /> },
              ]} />
            )}
          </Card>
        )}
        {can('wo.view') && (
          <Card>
            <CardHeader title="Production board" actions={<Link to="/app/make/orders" className="text-sm font-medium text-brand-700">All jobs</Link>} />
            {activeWOs.length === 0 ? <EmptyState title="No active jobs" /> : (
              <Table rowKey={(r) => r.id} rows={activeWOs} onRowClick={(w) => navigate(`/app/make/orders/${w.id}`)} columns={[
                { key: 'n', header: 'Job', render: (w) => <span className="font-medium text-slate-900">{w.no}</span> },
                { key: 'i', header: 'Item', render: (w) => E.findItem(db, w.itemId)?.name },
                { key: 'p', header: 'Progress', render: (w) => {
                  const pct = Math.min(100, Number(D(w.goodQty).dividedBy(w.qty).times(100).toFixed(0)));
                  return <div className="flex items-center gap-2"><div className="h-2 w-24 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand-600" style={{ width: `${pct}%` }} /></div><span className="text-xs tabular-nums text-slate-600">{w.goodQty}/{w.qty}</span></div>;
                } },
                { key: 's', header: 'Status', render: (w) => <StatusChip status={w.running ? 'Running' : w.status} /> },
              ]} />
            )}
          </Card>
        )}
        {can('qc.decide') && (
          <Card>
            <CardHeader title="QC queue" actions={<Link to="/app/quality" className="text-sm font-medium text-brand-700">Open</Link>} />
            {qcq.length === 0 ? <EmptyState title="Nothing waiting for inspection" /> : (
              <ul className="divide-y divide-slate-100">{qcq.map((g) => (
                <li key={g.id}><Link to="/app/quality" className="flex justify-between px-5 py-3 text-sm hover:bg-slate-50">
                  <span><b className="text-slate-900">{g.no}</b> · {E.findParty(db, g.vendorId)?.name}</span>
                  <span className="text-slate-500">{g.lines.map((l) => `${qty(l.qty, E.findItem(db, l.itemId)?.uom)} ${E.findItem(db, l.itemId)?.name}`).join(', ')}</span>
                </Link></li>))}</ul>
            )}
          </Card>
        )}
        {user.role === 'salesperson' && (
          <Card>
            <CardHeader title="Follow-ups due" actions={<Link to="/app/sell/leads" className="text-sm font-medium text-brand-700">Pipeline</Link>} />
            {followUps.length === 0 ? <EmptyState title="No follow-ups due today" /> : (
              <ul className="divide-y divide-slate-100">{followUps.map((l) => (
                <li key={l.id} className="flex justify-between px-5 py-3 text-sm"><span><b>{l.company}</b> · {l.name} · {l.phone}</span><span className="text-slate-500">{fmtDate(l.nextFollowUp)}</span></li>))}</ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
