import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Lock, Printer, Receipt as ReceiptIcon } from 'lucide-react';
import { D, STATE_CODES, sum } from '@erp/gst-rules';
import { useAction, useCan, useDb, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import { Button, Card, EmptyState, Notice, PageHeader, SearchBox, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, downloadFile, fmtDate, fmtDateTime, inr, qty, toCsv } from '@/lib/format';

const invStatus = (status: string) => (status === 'Finalized' ? 'Unpaid' : status);

export function Invoices() {
  useTitle('Invoices');
  const db = useDb();
  const user = useUser();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<'' | 'POS' | 'SO'>('');
  const rows = useMemo(() => [...db.invoices].reverse().filter((i) =>
    (user.role !== 'salesperson' || (i.soId && db.sos.find((s) => s.id === i.soId)?.createdBy === user.id)) &&
    (user.role !== 'counter' || i.source === 'POS') &&
    (!src || i.source === src) && (!q || `${i.no} ${i.customerName}`.toLowerCase().includes(q.toLowerCase()))), [db, q, src, user]);
  return (
    <div>
      <PageHeader title="Invoices" subtitle="Finalized invoices are immutable. Corrections are credit notes, never edits."
        actions={<Button variant="secondary" onClick={() => downloadFile('sales-register.csv', toCsv(rows.map((i) => ({ invoice: i.no, date: fmtDate(i.date), customer: i.customerName, gstin: i.customerGstin ?? '', place_of_supply: STATE_CODES[i.posStateCode], taxable: i.taxable, cgst: i.cgst, sgst: i.sgst, igst: i.igst, round_off: i.roundOff, total: i.grandTotal, paid: i.paid }))), 'text/csv')}>Export sales register</Button>} />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <SearchBox value={q} onChange={setQ} placeholder="Invoice no. or customer" />
          <div className="flex gap-1">{([['', 'All'], ['POS', 'Counter'], ['SO', 'From orders']] as const).map(([v, l]) => <button key={v} onClick={() => setSrc(v)} className={cn('rounded-md px-3 py-1.5 text-sm', src === v ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>)}</div>
          <span className="ml-auto text-sm text-slate-500">{rows.length} invoices · {inr(sum(rows.map((r) => r.grandTotal)), { decimals: 0 })}</span>
        </div>
        <Table rowKey={(i) => i.id} rows={rows.slice(0, 200)} onRowClick={(i) => navigate(`/app/bill/invoices/${i.id}`)}
          empty={<EmptyState icon={<ReceiptIcon className="h-6 w-6" />} title="No invoices yet" body="Bills made at the counter or from sales orders appear here." />}
          columns={[
            { key: 'n', header: 'Invoice', render: (i) => <span className="font-medium text-slate-900">{i.no}</span> },
            { key: 'd', header: 'Date', render: (i) => fmtDate(i.date) },
            { key: 'c', header: 'Customer', render: (i) => <span>{i.customerName}{i.customerGstin && <span className="block font-mono text-xs text-slate-500">{i.customerGstin}</span>}</span> },
            { key: 's', header: 'Source', render: (i) => i.source === 'POS' ? 'Counter' : 'Sales order' },
            { key: 'tx', header: 'Tax', align: 'right', render: (i) => inr(D(i.cgst).plus(i.sgst).plus(i.igst)) },
            { key: 't', header: 'Total', align: 'right', render: (i) => <b>{inr(i.grandTotal)}</b> },
            { key: 'st', header: 'Status', render: (i) => <StatusChip status={invStatus(i.status)} /> },
          ]} />
      </Card>
    </div>
  );
}

export function InvoiceDetail() {
  const { id } = useParams();
  const db = useDb();
  const inv = db.invoices.find((i) => i.id === id);
  useTitle(inv?.no ?? 'Invoice');
  if (!inv) return <Card><EmptyState title="Invoice not found" action={<Link to="/app/bill/invoices"><Button variant="secondary">All invoices</Button></Link>} /></Card>;
  const c = db.company;
  const cust = E.findParty(db, inv.customerId);
  const hsn = Object.values(inv.lines.reduce<Record<string, { hsn: string; rate: string; taxable: ReturnType<typeof D>; tax: ReturnType<typeof D> }>>((acc, l) => {
    const k = `${l.hsn}-${l.gstRate}`;
    const e = acc[k] ?? { hsn: l.hsn, rate: l.gstRate, taxable: D(0), tax: D(0) };
    e.taxable = e.taxable.plus(l.taxable); e.tax = e.tax.plus(l.cgst).plus(l.sgst).plus(l.igst);
    acc[k] = e; return acc;
  }, {}));

  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-3">{inv.no} <StatusChip status={invStatus(inv.status)} /></span>} crumbs={[{ label: 'Invoices', to: '/app/bill/invoices' }, { label: inv.no }]}
        actions={<Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print / PDF</Button>} />
      <Notice tone="info" className="no-print mb-5"><span className="inline-flex items-center gap-1"><Lock className="h-4 w-4" /> Finalized {fmtDateTime(inv.date)} by {E.userName(db, inv.createdBy)}. This invoice can't be edited or deleted. Use a credit note to correct it.</span>{inv.overrideBy && ` Discount override approved by ${E.userName(db, inv.overrideBy)} (Manager PIN).`}</Notice>
      <Card className="mx-auto max-w-4xl p-8">
        <div className="flex justify-between gap-6 border-b border-slate-200 pb-5">
          <div><p className="text-xl font-bold text-slate-900">{c.name}</p><p className="text-sm text-slate-600">{c.address}</p><p className="text-sm text-slate-600">{c.gstin ? `GSTIN ${c.gstin} · PAN ${c.pan}` : 'Not registered under GST'}</p></div>
          <div className="text-right"><p className="text-lg font-semibold tracking-wide text-slate-900">{(inv.docType ?? 'Tax invoice').toUpperCase()}</p><p className="text-sm">No. <b>{inv.no}</b></p><p className="text-sm">Date {fmtDate(inv.date)}</p></div>
        </div>
        <div className="grid grid-cols-2 gap-6 border-b border-slate-200 py-4 text-sm">
          <div><p className="text-xs font-semibold uppercase text-slate-500">Bill to</p><p className="font-medium">{inv.customerName}</p>{cust && <p className="text-slate-600">{cust.city} · {cust.phone}</p>}{inv.customerGstin && <p className="font-mono text-xs">GSTIN {inv.customerGstin}</p>}</div>
          <div><p className="text-xs font-semibold uppercase text-slate-500">Place of supply</p><p>{STATE_CODES[inv.posStateCode]} ({inv.posStateCode}) · {inv.intraState ? 'Intra-state' : 'Inter-state'}</p></div>
        </div>
        <table className="mt-4 w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500"><th className="py-2">#</th><th>Item</th><th>HSN</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Disc</th><th className="text-right">Taxable</th><th className="text-right">GST</th><th className="text-right">Amount</th></tr></thead>
          <tbody>{inv.lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-100"><td className="py-2">{i + 1}</td><td>{l.name}</td><td>{l.hsn}</td><td className="text-right">{qty(l.qty, l.uom)}</td><td className="text-right tabular-nums">{inr(l.rate)}</td><td className="text-right">{D(l.discountPct).gt(0) ? `${l.discountPct}%` : '—'}</td><td className="text-right tabular-nums">{inr(l.taxable)}</td><td className="text-right">{l.gstRate}%</td><td className="text-right tabular-nums">{inr(l.total)}</td></tr>
          ))}</tbody>
        </table>
        <div className="mt-4 flex flex-wrap justify-between gap-6">
          <table className="text-xs">
            <thead><tr className="text-left text-slate-500"><th className="pr-4">HSN</th><th className="pr-4">Rate</th><th className="pr-4 text-right">Taxable</th><th className="text-right">Tax</th></tr></thead>
            <tbody>{hsn.map((h) => <tr key={h.hsn + h.rate}><td className="pr-4">{h.hsn}</td><td className="pr-4">{h.rate}%</td><td className="pr-4 text-right">{inr(h.taxable)}</td><td className="text-right">{inr(h.tax)}</td></tr>)}</tbody>
          </table>
          <dl className="w-64 space-y-1 text-sm">
            <div className="flex justify-between"><dt>Taxable value</dt><dd className="tabular-nums">{inr(inv.taxable)}</dd></div>
            {inv.intraState ? <><div className="flex justify-between"><dt>CGST</dt><dd className="tabular-nums">{inr(inv.cgst)}</dd></div><div className="flex justify-between"><dt>SGST</dt><dd className="tabular-nums">{inr(inv.sgst)}</dd></div></>
              : <div className="flex justify-between"><dt>IGST</dt><dd className="tabular-nums">{inr(inv.igst)}</dd></div>}
            <div className="flex justify-between"><dt>Round off</dt><dd className="tabular-nums">{inr(inv.roundOff)}</dd></div>
            <div className="flex justify-between border-t border-slate-200 pt-1 text-base font-bold"><dt>Grand total</dt><dd className="tabular-nums">{inr(inv.grandTotal)}</dd></div>
            <div className="flex justify-between text-slate-600"><dt>Paid</dt><dd className="tabular-nums">{inr(inv.paid)}</dd></div>
            <div className="flex justify-between font-medium"><dt>Balance due</dt><dd className="tabular-nums">{inr(D(inv.grandTotal).minus(inv.paid))}</dd></div>
          </dl>
        </div>
        <div className="mt-6 border-t border-slate-200 pt-4 text-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Payments</p>
          {inv.payments.map((p, i) => <p key={i}>{fmtDateTime(p.at)} · {p.mode}{p.ref ? ` (${p.ref})` : ''} · {inr(p.amount)}</p>)}
          {inv.docType === 'Bill of supply' && <p className="mt-3 text-xs text-slate-600">Bill of Supply: issued by a supplier not registered under GST. No GST charged.</p>}
          <p className="mt-3 text-xs text-slate-500">IRN / e-invoice: not generated. The IRP integration isn't connected in demo mode. Check the e-invoicing rule in Compliance rules.</p>
        </div>
      </Card>
    </div>
  );
}

export function Shifts() {
  useTitle('Shifts');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const user = useUser();
  return (
    <div>
      <PageHeader title="Counter shifts" subtitle="Cash count vs system total for every shift" actions={can('pos.bill') && <Link to="/pos"><Button>Open billing counter</Button></Link>} />
      <Card>
        <Table rowKey={(s) => s.id} rows={[...db.shifts].reverse()} empty={<EmptyState title="No shifts yet" />} columns={[
          { key: 'c', header: 'Counter', render: (s) => s.counter },
          { key: 'o', header: 'Opened', render: (s) => <span>{fmtDateTime(s.openedAt)}<span className="block text-xs text-slate-500">{E.userName(db, s.openedBy)}</span></span> },
          { key: 'b', header: 'Bills', align: 'right', render: (s) => db.invoices.filter((i) => i.shiftId === s.id).length },
          { key: 'sales', header: 'Sales', align: 'right', render: (s) => inr(sum(db.invoices.filter((i) => i.shiftId === s.id).map((i) => i.grandTotal)), { decimals: 0 }) },
          { key: 'e', header: 'Expected cash', align: 'right', render: (s) => s.expectedCash ? inr(s.expectedCash) : '—' },
          { key: 'k', header: 'Counted', align: 'right', render: (s) => s.countedCash ? inr(s.countedCash) : '—' },
          { key: 'v', header: 'Variance', align: 'right', render: (s) => s.variance ? <span className={cn(!D(s.variance).isZero() && 'font-medium text-amber-700')}>{inr(s.variance)}</span> : '—' },
          { key: 's', header: 'Status', render: (s) => <StatusChip status={s.status} /> },
          { key: 'a', header: '', align: 'right', render: (s) => s.status === 'Variance pending' && can('pos.shift_variance_approve') && s.openedBy !== user.id
            ? <Button size="sm" variant="secondary" onClick={() => act((c) => E.approveShiftVariance(c, s.id), 'Variance signed off and posted')}>Sign off</Button>
            : s.approvedBy ? <span className="text-xs text-slate-500">Signed off by {E.userName(db, s.approvedBy)}</span> : null },
        ]} />
      </Card>
    </div>
  );
}
