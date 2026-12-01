import { useMemo, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { D } from '@erp/gst-rules';
import { useCan, useDb } from '@/store/store';
import * as E from '@/domain/engine';
import type { DB } from '@/domain/types';
import type { Permission } from '@/lib/rbac';
import { Button, Card, EmptyState, Field, Input, PageHeader } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, downloadFile, fmtDate, istDayKey, toCsv } from '@/lib/format';

type Row = Record<string, string | number>;
interface Report { id: string; name: string; desc: string; perm: Permission; dated: boolean; run: (db: DB, from: string, to: string) => Row[] }

const inRange = (iso: string, from: string, to: string) => { const k = istDayKey(iso); return k >= from && k <= to; };

const REPORTS: Report[] = [
  { id: 'sales', name: 'Sales register', desc: 'Every finalized invoice with tax split', perm: 'invoice.view', dated: true,
    run: (db, f, t) => db.invoices.filter((i) => inRange(i.date, f, t)).map((i) => ({ Invoice: i.no, Date: fmtDate(i.date), Customer: i.customerName, GSTIN: i.customerGstin ?? '', Taxable: i.taxable, CGST: i.cgst, SGST: i.sgst, IGST: i.igst, Total: i.grandTotal, Paid: i.paid })) },
  { id: 'item-sales', name: 'Sales by item', desc: 'Quantity and taxable value per item', perm: 'invoice.view', dated: true,
    run: (db, f, t) => {
      const m = new Map<string, { q: ReturnType<typeof D>; v: ReturnType<typeof D> }>();
      for (const i of db.invoices.filter((x) => inRange(x.date, f, t))) for (const l of i.lines) { const e = m.get(l.name) ?? { q: D(0), v: D(0) }; e.q = e.q.plus(l.qty); e.v = e.v.plus(l.taxable); m.set(l.name, e); }
      return [...m.entries()].sort((a, b) => b[1].v.comparedTo(a[1].v)).map(([k, e]) => ({ Item: k, Quantity: e.q.toString(), 'Taxable value': e.v.toFixed(2) }));
    } },
  { id: 'purchase', name: 'Purchase order register', desc: 'POs with status and value', perm: 'purchase.view', dated: true,
    run: (db, f, t) => db.pos.filter((p) => inRange(p.createdAt, f, t)).map((p) => ({ PO: p.no, Date: fmtDate(p.createdAt), Vendor: E.findParty(db, p.vendorId)?.name ?? '', Taxable: p.taxable, Tax: p.tax, Total: p.grandTotal, Status: p.status })) },
  { id: 'valuation', name: 'Stock valuation', desc: 'On-hand quantity at weighted-average cost', perm: 'item.view_cost', dated: false,
    run: (db) => db.items.map((i) => ({ Code: i.code, Item: i.name, UoM: i.uom, 'On hand': E.stockQty(db, i.id).toString(), 'Avg cost': E.avgCost(db, i.id).toFixed(2), Value: E.stockValue(db, i.id).toFixed(2) })) },
  { id: 'production', name: 'Production & scrap', desc: 'Work orders with yield and rejection %', perm: 'wo.view', dated: true,
    run: (db, f, t) => db.wos.filter((w) => inRange(w.createdAt, f, t)).map((w) => { const tot = D(w.goodQty).plus(w.rejectQty); return { WO: w.no, Item: E.findItem(db, w.itemId)?.name ?? '', Planned: w.qty, Good: w.goodQty, Rejected: w.rejectQty, 'Reject %': tot.gt(0) ? D(w.rejectQty).dividedBy(tot).times(100).toFixed(1) : '0', Status: w.status }; }) },
  { id: 'vendor', name: 'Vendor performance', desc: 'POs, QC acceptance and on-time receipt', perm: 'purchase.view', dated: false,
    run: (db) => db.parties.filter((p) => p.kind === 'vendor').map((v) => {
      const grnLines = db.grns.filter((g) => g.vendorId === v.id && g.status !== 'QC pending').flatMap((g) => g.lines);
      const recv = grnLines.reduce((a, l) => a.plus(l.qty), D(0));
      const pos = db.pos.filter((p) => p.vendorId === v.id);
      const grns = db.grns.filter((g) => g.vendorId === v.id);
      const onTime = grns.filter((g) => istDayKey(g.createdAt) <= (db.pos.find((p) => p.id === g.poId)?.expectedDate ?? '')).length;
      return { Vendor: v.name, POs: pos.length, Receipts: grns.length, 'On-time %': grns.length ? ((onTime / grns.length) * 100).toFixed(0) : '—', 'QC acceptance %': recv.gt(0) ? grnLines.reduce((a, l) => a.plus(l.accepted), D(0)).dividedBy(recv).times(100).toFixed(1) : '—' };
    }) },
  { id: 'audit', name: 'Audit log', desc: 'Who did what, when', perm: 'audit.view', dated: true,
    run: (db, f, t) => db.audit.filter((a) => inRange(a.at, f, t)).reverse().map((a) => ({ Seq: a.seq, When: fmtDate(a.at), User: E.userName(db, a.userId), Action: a.action, Summary: a.summary })) },
];

export default function Reports() {
  useTitle('Reports');
  const db = useDb();
  const can = useCan();
  const avail = REPORTS.filter((r) => can(r.perm));
  const [sel, setSel] = useState(avail[0]?.id);
  const [from, setFrom] = useState(istDayKey(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(istDayKey(new Date()));
  const rep = avail.find((r) => r.id === sel);
  const rows = useMemo(() => (rep ? rep.run(db, from, to) : []), [rep, db, from, to]);
  const cols = rows[0] ? Object.keys(rows[0]) : [];
  const numeric = (c: string) => rows.every((r) => /^-?\d+(\.\d+)?$/.test(String(r[c])));

  return (
    <div>
      <PageHeader title="Report centre" subtitle="Live reports from posted records. Export any of them to CSV." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <Card className="h-fit p-2">
          {avail.map((r) => (
            <button key={r.id} onClick={() => setSel(r.id)} className={cn('block w-full rounded-lg px-3 py-2.5 text-left', sel === r.id ? 'bg-brand-50' : 'hover:bg-slate-50')}>
              <span className={cn('block text-sm font-medium', sel === r.id ? 'text-brand-800' : 'text-slate-800')}>{r.name}</span>
              <span className="block text-xs text-slate-500">{r.desc}</span>
            </button>
          ))}
        </Card>
        <Card className="lg:col-span-3">
          {!rep ? <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No reports available for your role" /> : <>
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
              <div className="mr-auto"><h2 className="font-semibold text-slate-900">{rep.name}</h2><p className="text-sm text-slate-500">{rows.length} rows</p></div>
              {rep.dated && <><Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></>}
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} disabled={!rows.length} onClick={() => downloadFile(`${rep.id}-${from}-${to}.csv`, toCsv(rows), 'text/csv')}>CSV</Button>
            </div>
            {rows.length === 0 ? <EmptyState title="No data for these filters" body="Try a wider date range." /> : (
              <div className="max-h-[65vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50"><tr>{cols.map((c) => <th key={c} className={cn('px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500', numeric(c) && 'text-right')}>{c}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className={cn('px-4 py-2', numeric(c) && 'text-right tabular-nums')}>{r[c]}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
          </>}
        </Card>
      </div>
    </div>
  );
}
