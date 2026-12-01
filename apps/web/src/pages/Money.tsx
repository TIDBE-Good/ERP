import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronDown, XCircle } from 'lucide-react';
import { D, sum } from '@erp/gst-rules';
import { useAction, useCan, useDb } from '@/store/store';
import * as E from '@/domain/engine';
import { ACCOUNTS, type Invoice } from '@/domain/types';
import { Button, Card, CardHeader, EmptyState, Field, Input, Modal, PageHeader, Select, Stat, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, fmtDate, fmtDateTime, inr, inrCompact } from '@/lib/format';

const BUCKETS = ['0–30 days', '31–60 days', '61–90 days', '90+ days'] as const;
const bucket = (days: number) => (days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3);

export function Receivables() {
  useTitle('Receivables');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const [pay, setPay] = useState<Invoice | null>(null);
  const [amt, setAmt] = useState('');
  const [mode, setMode] = useState<'Bank' | 'Cash' | 'UPI' | 'Card'>('Bank');
  const [ref, setRef] = useState('');
  const open = db.invoices.filter((i) => D(i.paid).lt(i.grandTotal));
  const age = (i: Invoice) => Math.floor((Date.now() - new Date(i.date).getTime()) / 86400000);
  const totals = BUCKETS.map((_, b) => sum(open.filter((i) => bucket(age(i)) === b).map((i) => D(i.grandTotal).minus(i.paid))));
  return (
    <div>
      <PageHeader title="Receivables" subtitle="Money to collect · ageing from the invoice date" />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">{BUCKETS.map((b, i) => <Stat key={b} label={b} value={inrCompact(totals[i])} tone={i >= 2 && totals[i].gt(0) ? 'bad' : i === 1 && totals[i].gt(0) ? 'warn' : 'default'} />)}</div>
      <Card>
        <Table rowKey={(i) => i.id} rows={open.sort((a, b) => a.date.localeCompare(b.date))} empty={<EmptyState title="Nothing to collect" body="All invoices are fully paid." />} columns={[
          { key: 'n', header: 'Invoice', render: (i) => <Link className="font-medium text-brand-700" to={`/app/bill/invoices/${i.id}`}>{i.no}</Link> },
          { key: 'c', header: 'Customer', render: (i) => i.customerName },
          { key: 'd', header: 'Date', render: (i) => fmtDate(i.date) },
          { key: 'a', header: 'Age', render: (i) => { const d = age(i); const cd = E.findParty(db, i.customerId)?.creditDays ?? 0; return <span className={cn(d > cd && 'font-medium text-red-700')}>{d} days{d > cd ? ` (credit ${cd}d)` : ''}</span>; } },
          { key: 't', header: 'Total', align: 'right', render: (i) => inr(i.grandTotal) },
          { key: 'p', header: 'Received', align: 'right', render: (i) => inr(i.paid) },
          { key: 'b', header: 'Balance', align: 'right', render: (i) => <b>{inr(D(i.grandTotal).minus(i.paid))}</b> },
          { key: 'x', header: '', align: 'right', render: (i) => can('receipt.record') && <Button size="sm" variant="secondary" onClick={() => { setPay(i); setAmt(D(i.grandTotal).minus(i.paid).toFixed(2)); setRef(''); }}>Record receipt</Button> },
        ]} />
      </Card>
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Receipt against ${pay?.no}`} footer={<><Button variant="secondary" onClick={() => setPay(null)}>Cancel</Button>
        <Button onClick={() => { if (pay && act((c) => E.recordReceipt(c, pay.id, amt, mode, ref || undefined), 'Receipt recorded and posted')) setPay(null); }}>Save receipt</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount ₹"><Input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} /></Field>
          <Field label="Mode"><Select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>{['Bank', 'UPI', 'Cash', 'Card'].map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Reference / UTR" className="col-span-2"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        </div>
      </Modal>
    </div>
  );
}

export function Vouchers() {
  useTitle('Day book');
  const db = useDb();
  const [type, setType] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = [...db.vouchers].reverse().filter((v) => !type || v.type === type);
  return (
    <div>
      <PageHeader title="Day book" subtitle="Every voucher is balanced (Dr = Cr) or rejected. Posted vouchers are never edited — corrections are reversals." />
      <Card>
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <Select className="w-48" value={type} onChange={(e) => setType(e.target.value)} aria-label="Voucher type"><option value="">All types</option>{['Sales', 'Receipt', 'Stock', 'Journal', 'Opening'].map((t) => <option key={t}>{t}</option>)}</Select>
          <span className="text-sm text-slate-500">{rows.length} vouchers</span>
        </div>
        {rows.length === 0 ? <EmptyState title="No vouchers yet" /> : (
          <ul className="divide-y divide-slate-100">
            {rows.slice(0, 200).map((v) => {
              const total = sum(v.lines.map((l) => l.dr));
              const isOpen = openId === v.id;
              return (
                <li key={v.id}>
                  <button onClick={() => setOpenId(isOpen ? null : v.id)} className="flex w-full items-center gap-4 px-5 py-3 text-left text-sm hover:bg-slate-50">
                    <ChevronDown className={cn('h-4 w-4 text-slate-400 transition', isOpen && 'rotate-180')} />
                    <span className="w-28 font-medium text-slate-900">{v.no}</span>
                    <span className="w-36 text-slate-500">{fmtDateTime(v.date)}</span>
                    <span className="w-20"><span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{v.type}</span></span>
                    <span className="flex-1 truncate">{v.narration}</span>
                    <span className="tabular-nums">{inr(total)}</span>
                  </button>
                  {isOpen && (
                    <table className="mb-3 ml-14 w-[calc(100%-5rem)] text-sm">
                      <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
                      <tbody>{v.lines.map((l, i) => <tr key={i} className="border-t border-slate-100"><td className="py-1.5">{l.account}</td><td className="text-right tabular-nums">{D(l.dr).isZero() ? '' : inr(l.dr)}</td><td className="text-right tabular-nums">{D(l.cr).isZero() ? '' : inr(l.cr)}</td></tr>)}</tbody>
                    </table>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function TrialBalance() {
  useTitle('Trial balance');
  const db = useDb();
  const tb = useMemo(() => E.trialBalance(db), [db]);
  const rows = ACCOUNTS.map((a) => {
    const e = tb.get(a.name);
    const bal = e ? e.dr.minus(e.cr) : D(0);
    return { ...a, dr: bal.gt(0) ? bal : D(0), cr: bal.lt(0) ? bal.abs() : D(0) };
  }).filter((r) => !r.dr.isZero() || !r.cr.isZero());
  const totDr = sum(rows.map((r) => r.dr)), totCr = sum(rows.map((r) => r.cr));
  const balanced = totDr.equals(totCr);
  const income = sum(rows.filter((r) => r.group === 'Income').map((r) => r.cr.minus(r.dr)));
  const expenses = rows.filter((r) => r.group === 'Expenses');
  const expTotal = sum(expenses.map((r) => r.dr.minus(r.cr)));
  const stockRM = sum(db.items.filter((i) => E.inventoryAccount(i) === 'Inventory – Raw Material').map((i) => E.stockValue(db, i.id)));
  const stockFG = sum(db.items.filter((i) => E.inventoryAccount(i) === 'Inventory – Finished Goods').map((i) => E.stockValue(db, i.id)));
  const glRM = E.accountBalance(db, 'Inventory – Raw Material'), glFG = E.accountBalance(db, 'Inventory – Finished Goods');

  return (
    <div>
      <PageHeader title="Trial balance & P&L" subtitle={`As of ${fmtDate(new Date())} · built from ${db.vouchers.length} posted vouchers`} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Trial balance" actions={balanced ? <StatusChip status="Balanced" tone="green" /> : <StatusChip status="Out of balance" tone="red" />} />
          <Table rowKey={(r) => r.name} rows={rows} columns={[
            { key: 'a', header: 'Account', render: (r) => <span className="font-medium text-slate-900">{r.name}</span> },
            { key: 'g', header: 'Group', render: (r) => <span className="text-slate-500">{r.group}</span> },
            { key: 'd', header: 'Debit', align: 'right', render: (r) => r.dr.isZero() ? '' : inr(r.dr) },
            { key: 'c', header: 'Credit', align: 'right', render: (r) => r.cr.isZero() ? '' : inr(r.cr) },
          ]} />
          <div className="flex justify-end gap-10 border-t border-slate-200 px-4 py-3 text-sm font-semibold"><span>Total</span><span className="tabular-nums">{inr(totDr)}</span><span className="tabular-nums">{inr(totCr)}</span></div>
        </Card>
        <div className="space-y-6">
          <Card className="p-5">
            <h3 className="font-semibold text-slate-900">Profit & loss (to date)</h3>
            <div className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between"><span>Sales (net of GST)</span><span className="tabular-nums">{inr(income)}</span></div>
              {expenses.map((e) => <div key={e.name} className="flex justify-between text-slate-600"><span>{e.name}</span><span className="tabular-nums">({inr(e.dr.minus(e.cr))})</span></div>)}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold"><span>Net profit</span><span className={cn('tabular-nums', income.minus(expTotal).lt(0) && 'text-red-700')}>{inr(income.minus(expTotal))}</span></div>
              <p className="pt-1 text-xs text-slate-500">Labour, overheads and purchase invoices aren't posted yet, so this covers trading and material only.</p>
            </div>
          </Card>
          <Card className="p-5">
            <h3 className="font-semibold text-slate-900">Stock ↔ ledger reconciliation</h3>
            {[['Raw material', stockRM, glRM], ['Finished goods', stockFG, glFG]].map(([label, s, g]) => {
              const diff = (s as ReturnType<typeof D>).minus(g as ReturnType<typeof D>);
              const ok = diff.abs().lt(1);
              return (
                <div key={label as string} className="mt-3 text-sm">
                  <p className="flex items-center gap-1.5 font-medium">{ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}{label as string}</p>
                  <p className="text-slate-600">Stock ledger {inr(s as ReturnType<typeof D>)} · GL {inr(g as ReturnType<typeof D>)}{!diff.isZero() && ` · diff ${inr(diff)} (rounding)`}</p>
                </div>
              );
            })}
          </Card>
        </div>
      </div>
    </div>
  );
}
