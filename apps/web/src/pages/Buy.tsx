import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Mic, PackageCheck, Plus, Printer, Send, ShoppingCart, Trash2 } from 'lucide-react';
import { D } from '@erp/gst-rules';
import { useAction, useCan, useDb, useStore } from '@/store/store';
import * as E from '@/domain/engine';
import type { PO } from '@/domain/types';
import { Button, Card, CardHeader, EmptyState, Field, Input, KV, Modal, Notice, PageHeader, SearchBox, Select, StatusChip, Table, Tabs, Timeline } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, downloadFile, fmtDate, fmtDateTime, inr, qty, timeAgo, toCsv } from '@/lib/format';
import { STATE_CODES } from '@erp/gst-rules';

const todayPlus = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

// ─────────────────────────── Purchase requisitions

export function PRList() {
  useTitle('Purchase requisitions');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('new') === '1');
  const [lines, setLines] = useState([{ itemId: '', qty: '' }]);
  const [reason, setReason] = useState('');
  const rows = [...db.prs].reverse();

  const create = () => {
    const pr = act((c) => E.createPR(c, { lines: lines.filter((l) => l.itemId), reason }), (p) => `${p.no} ${p.status === 'Approved' ? 'auto-approved' : 'sent for approval'}`);
    if (pr) { setOpen(false); setLines([{ itemId: '', qty: '' }]); setReason(''); setParams({}); }
  };

  return (
    <div>
      <PageHeader title="Purchase requisitions" subtitle="Requests to buy · below the plant limit they approve automatically"
        actions={can('pr.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New request</Button>} />
      <Card>
        <Table rowKey={(r) => r.id} rows={rows}
          empty={<EmptyState title="No requests yet" body="Raise a request when material runs low — or use 'Create draft PRs' on the low-stock list." />}
          columns={[
            { key: 'no', header: 'Number', render: (r) => <span className="font-medium text-slate-900">{r.no}</span> },
            { key: 'items', header: 'Items', render: (r) => r.lines.map((l) => `${qty(l.qty, E.findItem(db, l.itemId)?.uom)} ${E.findItem(db, l.itemId)?.name}`).join(', ') },
            { key: 'reason', header: 'Reason', render: (r) => <span className="text-slate-500">{r.reason || '—'}</span> },
            { key: 'val', header: 'Est. value', align: 'right', render: (r) => inr(r.estValue) },
            { key: 'by', header: 'Raised by', render: (r) => <span>{E.userName(db, r.createdBy)}<span className="block text-xs text-slate-500">{timeAgo(r.createdAt)}</span></span> },
            { key: 'st', header: 'Status', render: (r) => <StatusChip status={r.status} /> },
            { key: 'a', header: '', align: 'right', render: (r) => r.status === 'Approved' && can('po.create')
              ? <Button size="sm" variant="secondary" onClick={() => navigate(`/app/buy/orders/new?pr=${r.id}`)}>Convert to PO</Button>
              : r.poId ? <Link className="text-sm text-brand-700" to={`/app/buy/orders/${r.poId}`}>View PO</Link> : null },
          ]} />
      </Card>
      <Modal open={open} onClose={() => { setOpen(false); setParams({}); }} title="Request to buy"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={create}>Submit request</Button></>}>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="flex gap-2">
              <Select value={l.itemId} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, itemId: e.target.value } : x))} aria-label="Item">
                <option value="">Choose item…</option>
                {db.items.filter((it) => it.type !== 'FG').map((it) => <option key={it.id} value={it.id}>{it.name} ({qty(E.availableQty(db, it.id), it.uom)} available)</option>)}
              </Select>
              <Input className="w-28" placeholder="Qty" inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, qty: e.target.value.replace(/[^0-9.]/g, '') } : x))} aria-label="Quantity" />
              <Button variant="ghost" aria-label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length === 1}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => setLines([...lines, { itemId: '', qty: '' }])}>Add item</Button>
          <Field label="Why is it needed?"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Stock low for WO-0004" /></Field>
          <p className="text-sm text-slate-500">Requests up to {inr(db.settings.prAutoApproveLimit, { decimals: 0 })} estimated value are approved automatically.</p>
        </div>
      </Modal>
    </div>
  );
}

// ─────────────────────────── Purchase orders

const PO_FILTERS = ['All', 'Pending approval', 'Open', 'Closed'] as const;

export function POList() {
  useTitle('Purchase orders');
  const db = useDb();
  const can = useCan();
  const navigate = useNavigate();
  const [f, setF] = useState<(typeof PO_FILTERS)[number]>('All');
  const [q, setQ] = useState('');
  const rows = useMemo(() => [...db.pos].reverse().filter((p) => {
    if (f === 'Pending approval' && p.status !== 'Pending approval') return false;
    if (f === 'Open' && !E.isReceivable(p) && p.status !== 'Draft') return false;
    if (f === 'Closed' && !['Closed', 'Rejected', 'Cancelled'].includes(p.status)) return false;
    const v = E.findParty(db, p.vendorId)?.name ?? '';
    return !q || `${p.no} ${v}`.toLowerCase().includes(q.toLowerCase());
  }), [db, f, q]);
  const today = todayPlus(0);

  return (
    <div>
      <PageHeader title="Purchase orders" subtitle="Orders to suppliers"
        actions={<>
          <Button variant="secondary" onClick={() => downloadFile('purchase-orders.csv', toCsv(rows.map((p) => ({ number: p.no, vendor: E.findParty(db, p.vendorId)?.name, date: fmtDate(p.createdAt), taxable: p.taxable, tax: p.tax, total: p.grandTotal, status: p.status }))), 'text/csv')}>Export CSV</Button>
          {can('po.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate('/app/buy/orders/new')}>New PO</Button>}
        </>} />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <div className="flex gap-1">{PO_FILTERS.map((x) => <button key={x} onClick={() => setF(x)} className={cn('rounded-md px-3 py-1.5 text-sm', f === x ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100')}>{x}</button>)}</div>
          <div className="ml-auto"><SearchBox value={q} onChange={setQ} placeholder="Search PO or vendor" /></div>
        </div>
        <Table rowKey={(r) => r.id} rows={rows} onRowClick={(p) => navigate(`/app/buy/orders/${p.id}`)}
          empty={<EmptyState title={q || f !== 'All' ? 'No orders match' : 'No purchase orders yet'} body="Create your first purchase order, or ask the assistant: “Create a PO for 500 kg MS sheet from ABC Metals”." action={can('po.create') && <Button onClick={() => navigate('/app/buy/orders/new')}>New PO</Button>} />}
          columns={[
            { key: 'no', header: 'PO', render: (p) => <span className="font-medium text-slate-900">{p.no}</span> },
            { key: 'v', header: 'Vendor', render: (p) => E.findParty(db, p.vendorId)?.name },
            { key: 'i', header: 'Items', render: (p) => <span className="text-slate-500">{p.lines.map((l) => E.findItem(db, l.itemId)?.name).join(', ')}</span> },
            { key: 'd', header: 'Deliver by', render: (p) => <span className={cn(E.isReceivable(p) && p.expectedDate < today && 'font-medium text-red-700')}>{fmtDate(p.expectedDate)}</span> },
            { key: 't', header: 'Total', align: 'right', render: (p) => inr(p.grandTotal) },
            { key: 's', header: 'Status', render: (p) => <span className="flex items-center gap-1.5"><StatusChip status={p.status} />{p.rateFlags.length > 0 && <span title={p.rateFlags.join('\n')} className="text-amber-600">⚠</span>}</span> },
          ]} />
      </Card>
    </div>
  );
}

export function PONew() {
  useTitle('New purchase order');
  const db = useDb();
  const act = useAction();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const pr = db.prs.find((p) => p.id === params.get('pr'));
  const vendors = db.parties.filter((p) => p.kind === 'vendor');
  const [vendorId, setVendorId] = useState(params.get('vendor') ?? '');
  const [lines, setLines] = useState<{ itemId: string; qty: string; rate: string }[]>(() => {
    if (pr) return pr.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: '' }));
    if (params.get('item')) return [{ itemId: params.get('item')!, qty: params.get('qty') ?? '', rate: params.get('rate') ?? '' }];
    return [{ itemId: '', qty: '', rate: '' }];
  });
  const vendor = E.findParty(db, vendorId);
  const [expected, setExpected] = useState(todayPlus(5));

  useEffect(() => {
    if (!vendorId) return;
    setLines((ls) => ls.map((l) => (l.itemId && !l.rate ? { ...l, rate: E.defaultRate(db, vendorId, l.itemId) } : l)));
    setExpected(todayPlus(E.findParty(db, vendorId)?.leadTimeDays ?? 5));
  }, [vendorId]); // eslint-disable-line react-hooks/exhaustive-deps

  const valid = lines.filter((l) => l.itemId && D(l.qty || 0).gt(0) && D(l.rate || 0).gt(0));
  const pv = vendorId && valid.length ? E.poPreview(db, vendorId, valid, new Date()) : null;

  const save = (submit: boolean) => {
    const po = act((c) => E.createPO(c, { vendorId, lines: valid, expectedDate: expected, prIds: pr ? [pr.id] : [], submit }), (p) => `${p.no} ${submit ? `submitted — ${p.status}` : 'saved as draft'}`);
    if (po) navigate(`/app/buy/orders/${po.id}`);
  };

  return (
    <div className="max-w-5xl">
      <PageHeader title="New purchase order" crumbs={[{ label: 'Purchase orders', to: '/app/buy/orders' }, { label: 'New' }]} subtitle={pr ? `From requisition ${pr.no}` : undefined} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Supplier" hint={vendor ? `GSTIN ${vendor.gstin ?? '—'} · ${STATE_CODES[vendor.stateCode]} · lead time ${vendor.leadTimeDays ?? '—'} days` : undefined}>
              <Select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">Choose supplier…</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </Field>
            <Field label="Deliver by"><Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
          </div>
          <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-700">Lines</h3>
          <div className="space-y-2">
            {lines.map((l, i) => {
              const it = E.findItem(db, l.itemId);
              return (
                <div key={i} className="grid grid-cols-12 items-start gap-2">
                  <Select className="col-span-6" value={l.itemId} aria-label="Item" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, itemId: e.target.value, rate: vendorId && e.target.value ? E.defaultRate(db, vendorId, e.target.value) : '' } : x))}>
                    <option value="">Item…</option>
                    {db.items.filter((x) => x.type !== 'FG').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                  <div className="col-span-2"><Input placeholder={`Qty${it ? ` (${it.uom})` : ''}`} inputMode="decimal" value={l.qty} aria-label="Quantity" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, qty: e.target.value.replace(/[^0-9.]/g, '') } : x))} /></div>
                  <div className="col-span-3"><Input placeholder="Rate ₹" inputMode="decimal" value={l.rate} aria-label="Rate" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, rate: e.target.value.replace(/[^0-9.]/g, '') } : x))} />
                    {it && <p className="mt-0.5 text-xs text-slate-500">GST {it.gstRate}% · 90d avg {E.rate90dAvg(db, it.id, new Date()) ? `₹${E.rate90dAvg(db, it.id, new Date())}` : '—'}</p>}</div>
                  <Button className="col-span-1" variant="ghost" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              );
            })}
          </div>
          <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => setLines([...lines, { itemId: '', qty: '', rate: '' }])}>Add line</Button>
        </Card>
        <Card className="h-fit p-5">
          <h3 className="font-semibold text-slate-900">Summary</h3>
          {!pv ? <p className="mt-2 text-sm text-slate-500">Choose a supplier and add at least one line with qty and rate.</p> : (
            <>
              <div className="mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Taxable</span><span className="tabular-nums">{inr(pv.totals.taxable)}</span></div>
                {pv.intraState ? <>
                  <div className="flex justify-between"><span className="text-slate-500">CGST</span><span className="tabular-nums">{inr(pv.totals.cgst)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">SGST</span><span className="tabular-nums">{inr(pv.totals.sgst)}</span></div>
                </> : <div className="flex justify-between"><span className="text-slate-500">IGST (inter-state)</span><span className="tabular-nums">{inr(pv.totals.igst)}</span></div>}
                <div className="flex justify-between"><span className="text-slate-500">Round off</span><span className="tabular-nums">{inr(pv.totals.roundOff)}</span></div>
                <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{inr(pv.totals.grandTotal)}</span></div>
              </div>
              <div className="mt-3">{pv.needsApproval ? <StatusChip status="Needs Manager approval" tone="amber" /> : <StatusChip status="Auto-approves" tone="green" />}</div>
              {pv.flags.map((f) => <Notice key={f} tone="warn" className="mt-3">{f}</Notice>)}
            </>
          )}
          <div className="mt-5 flex flex-col gap-2">
            <Button disabled={!pv} onClick={() => save(true)} icon={<Send className="h-4 w-4" />}>Submit</Button>
            <Button disabled={!pv} variant="secondary" onClick={() => save(false)}>Save as draft</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function poSummary(db: ReturnType<typeof useDb>, po: PO) {
  const v = E.findParty(db, po.vendorId)?.name;
  const items = po.lines.map((l) => `${qty(l.qty, E.findItem(db, l.itemId)?.uom)} ${E.findItem(db, l.itemId)?.name}`).join(', ');
  const last = po.history[po.history.length - 1];
  const waiting = po.status === 'Pending approval' ? `, waiting for approval since ${timeAgo(last.at)}` : '';
  return `PO to ${v} for ${items}, ${inr(po.grandTotal)}${waiting}.`;
}

export function PODetail() {
  const { id } = useParams();
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const userId = useStore((s) => s.userId);
  const navigate = useNavigate();
  const po = db.pos.find((p) => p.id === id);
  useTitle(po?.no ?? 'Purchase order');
  const [tab, setTab] = useState<'lines' | 'timeline' | 'messages'>('lines');
  if (!po) return <Card><EmptyState title="Purchase order not found" action={<Link to="/app/buy/orders"><Button variant="secondary">All POs</Button></Link>} /></Card>;
  const v = E.findParty(db, po.vendorId)!;
  const grns = db.grns.filter((g) => g.poId === po.id);
  const canApprove = po.status === 'Pending approval' && can('po.approve') && po.createdBy !== userId;

  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-3">{po.no} <StatusChip status={po.status} /></span>} crumbs={[{ label: 'Purchase orders', to: '/app/buy/orders' }, { label: po.no }]}
        actions={<>
          {po.status === 'Draft' && can('po.create') && <Button onClick={() => act((c) => E.submitPO(c, po.id), 'Submitted')} icon={<Send className="h-4 w-4" />}>Submit</Button>}
          {canApprove && <>
            <Button variant="success" icon={<Check className="h-4 w-4" />} onClick={() => act((c) => E.decidePO(c, po.id, true), 'Approved', 'Next: send it to the vendor.')}>Approve</Button>
            <Button variant="secondary" onClick={() => navigate('/app/approvals')}>Reject…</Button>
          </>}
          {po.status === 'Approved' && can('po.send') && <Button icon={<Send className="h-4 w-4" />} onClick={() => act((c) => E.sendPO(c, po.id), 'Sent to vendor (mock)', 'WhatsApp + email are queued in mock mode — no provider is connected.')}>Send to vendor</Button>}
          {po.status === 'Sent' && <Button variant="secondary" onClick={() => act((c) => E.vendorConfirmPO(c, po.id), 'Vendor confirmation recorded')}>Record vendor confirmation</Button>}
          {E.isReceivable(po) && can('grn.create') && <Button icon={<PackageCheck className="h-4 w-4" />} onClick={() => navigate(`/app/buy/receive?po=${po.id}`)}>Receive goods</Button>}
          <Button variant="ghost" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print</Button>
        </>} />
      <Notice tone="info" className="mb-5">{poSummary(db, po)}</Notice>
      {po.status === 'Pending approval' && po.createdBy === userId && <Notice tone="warn" className="mb-5">You created this PO, so another manager must approve it (maker-checker).</Notice>}
      {po.rateFlags.map((f) => <Notice key={f} tone="warn" className="mb-3">AI rate check: {f}</Notice>)}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="px-5 pt-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'lines', label: 'Lines' }, { value: 'timeline', label: 'Timeline' }, { value: 'messages', label: `Messages (${po.messages.length})` }]} /></div>
          {tab === 'lines' && <>
            <Table rowKey={(l) => l.itemId} rows={po.lines} columns={[
              { key: 'i', header: 'Item', render: (l) => <span><span className="font-medium text-slate-900">{E.findItem(db, l.itemId)?.name}</span><span className="block text-xs text-slate-500">HSN {E.findItem(db, l.itemId)?.hsn} · GST {l.gstRate}%</span></span> },
              { key: 'q', header: 'Ordered', align: 'right', render: (l) => qty(l.qty, E.findItem(db, l.itemId)?.uom) },
              { key: 'r', header: 'Received', align: 'right', render: (l) => qty(l.receivedQty, E.findItem(db, l.itemId)?.uom) },
              { key: 'rate', header: 'Rate', align: 'right', render: (l) => inr(l.rate) },
              { key: 'a', header: 'Amount', align: 'right', render: (l) => inr(D(l.qty).times(l.rate)) },
            ]} />
            <div className="flex justify-end border-t border-slate-100 px-5 py-4">
              <dl className="w-64 space-y-1 text-sm">
                <div className="flex justify-between"><dt className="text-slate-500">Taxable</dt><dd className="tabular-nums">{inr(po.taxable)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">{po.intraState ? 'CGST + SGST' : 'IGST'}</dt><dd className="tabular-nums">{inr(po.tax)}</dd></div>
                <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{inr(po.grandTotal)}</dd></div>
              </dl>
            </div>
          </>}
          {tab === 'timeline' && <div className="p-5"><Timeline items={po.history.map((h) => ({ at: fmtDateTime(h.at), title: h.action, by: E.userName(db, h.by), note: h.note }))} /></div>}
          {tab === 'messages' && <div className="p-5">{po.messages.length === 0 ? <p className="text-sm text-slate-500">Nothing sent yet. Messages are logged here once the PO is sent.</p> : (
            <Table rowKey={(m) => m.channel + m.at} rows={po.messages} columns={[
              { key: 'c', header: 'Channel', render: (m) => m.channel }, { key: 't', header: 'To', render: (m) => m.to },
              { key: 's', header: 'Status', render: (m) => <span className="text-amber-700">{m.status}</span> }, { key: 'a', header: 'At', render: (m) => fmtDateTime(m.at) }]} />)}</div>}
        </Card>
        <div className="space-y-6">
          <Card className="p-5">
            <KV items={[['Vendor', v.name], ['GSTIN', v.gstin ?? '—'], ['Place of supply', `${STATE_CODES[v.stateCode]} (${po.intraState ? 'intra-state' : 'inter-state'})`], ['Deliver by', fmtDate(po.expectedDate)], ['Created by', E.userName(db, po.createdBy)], ['Created', fmtDateTime(po.createdAt)]]} />
          </Card>
          <Card>
            <CardHeader title="Linked documents" />
            <ul className="divide-y divide-slate-100 text-sm">
              {po.prIds.map((pid) => <li key={pid} className="px-5 py-2.5">Requisition {db.prs.find((p) => p.id === pid)?.no}</li>)}
              {grns.map((g) => <li key={g.id} className="flex justify-between px-5 py-2.5"><span>{g.no}</span><StatusChip status={g.status} /></li>)}
              {!po.prIds.length && !grns.length && <li className="px-5 py-3 text-slate-500">None yet</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────── GRNs

export function GRNList() {
  useTitle('Goods receipts');
  const db = useDb();
  const can = useCan();
  const navigate = useNavigate();
  return (
    <div>
      <PageHeader title="Goods receipts (GRN)" subtitle="Materials received · stock goes to QC hold until inspected"
        actions={can('grn.create') && <Button icon={<PackageCheck className="h-4 w-4" />} onClick={() => navigate('/app/buy/receive')}>Materials arrived</Button>} />
      <Card>
        <Table rowKey={(g) => g.id} rows={[...db.grns].reverse()}
          empty={<EmptyState title="Nothing received yet" body="When a supplier delivers, tap “Materials arrived”." />}
          columns={[
            { key: 'n', header: 'GRN', render: (g) => <span className="font-medium text-slate-900">{g.no}</span> },
            { key: 'po', header: 'PO', render: (g) => <Link className="text-brand-700" to={`/app/buy/orders/${g.poId}`}>{db.pos.find((p) => p.id === g.poId)?.no}</Link> },
            { key: 'v', header: 'Supplier', render: (g) => E.findParty(db, g.vendorId)?.name },
            { key: 'i', header: 'Received', render: (g) => g.lines.map((l) => `${qty(l.qty, E.findItem(db, l.itemId)?.uom)} ${E.findItem(db, l.itemId)?.name}${l.lot ? ` (lot ${l.lot})` : ''}`).join(', ') },
            { key: 'a', header: 'Accepted / rejected', render: (g) => g.status === 'QC pending' ? '—' : g.lines.map((l) => `${l.accepted} / ${l.rejected}`).join(', ') },
            { key: 'd', header: 'Date', render: (g) => fmtDate(g.createdAt) },
            { key: 's', header: 'Status', render: (g) => <StatusChip status={g.status} /> },
          ]} />
      </Card>
    </div>
  );
}

/** Simple-mode wizard: one decision per screen, big targets, cards not tables. */
export function ReceiveWizard() {
  useTitle('Materials arrived');
  const db = useDb();
  const act = useAction();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const pre = db.pos.find((p) => p.id === params.get('po'));
  const [step, setStep] = useState(pre ? 2 : 0);
  const [vendorId, setVendorId] = useState(pre?.vendorId ?? '');
  const [poId, setPoId] = useState(pre?.id ?? '');
  const [recv, setRecv] = useState<Record<string, { qty: string; lot: string }>>({});
  const [done, setDone] = useState<string | null>(null);
  const [vq, setVq] = useState('');
  const po = db.pos.find((p) => p.id === poId);
  const vendorsWithOpen = db.parties.filter((p) => p.kind === 'vendor' && db.pos.some((o) => o.vendorId === p.id && E.isReceivable(o)))
    .filter((v) => !vq || v.name.toLowerCase().includes(vq.toLowerCase()));
  const steps = ['Who sent it?', 'Which order?', 'How much came?', 'Check'];

  const listen = (itemId: string) => {
    const Ctor = (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = 'en-IN';
    r.onresult = (e) => { const n = e.results[0][0].transcript.match(/\d+(\.\d+)?/); if (n) setRecv((s) => ({ ...s, [itemId]: { ...(s[itemId] ?? { lot: '' }), qty: n[0] } })); };
    r.start();
  };

  if (done) {
    return (
      <div className="mx-auto max-w-xl text-center">
        <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-10 w-10" /></div>
        <h1 className="text-3xl font-semibold text-slate-900">Done ✓</h1>
        <p className="mt-2 text-lg text-slate-600">{done} recorded. Sent to quality check.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button size="lg" variant="secondary" icon={<Printer className="h-5 w-5" />} onClick={() => window.print()}>Print labels</Button>
          <Button size="lg" onClick={() => navigate('/app')}>Back to home</Button>
        </div>
      </div>
    );
  }

  const lines = po?.lines.filter((l) => D(l.receivedQty).lt(l.qty)) ?? [];
  return (
    <div className="mx-auto max-w-3xl text-[17px]">
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" onClick={() => (step === 0 ? navigate(-1) : setStep(step - 1))} icon={<ArrowLeft className="h-5 w-5" />}>Back</Button>
        <div className="flex flex-1 justify-center gap-2" aria-label={`Step ${step + 1} of 4`}>
          {steps.map((s, i) => <span key={s} className={cn('h-2.5 w-10 rounded-full', i <= step ? 'bg-brand-600' : 'bg-slate-200')} />)}
        </div>
        <span className="w-20" />
      </div>
      <h1 className="mb-6 text-center text-3xl font-semibold text-slate-900">{steps[step]}</h1>

      {step === 0 && (
        <div className="space-y-3">
          <Input className="h-14 text-lg" placeholder="Search supplier…" value={vq} onChange={(e) => setVq(e.target.value)} />
          {vendorsWithOpen.length === 0 && <Card><EmptyState title="No supplier has an open order" body="An approved purchase order is needed before receiving goods." /></Card>}
          {vendorsWithOpen.map((v) => (
            <button key={v.id} onClick={() => { setVendorId(v.id); setStep(1); }} className="flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-surface p-5 text-left hover:border-brand-400">
              <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand-100 text-xl font-semibold text-brand-800">{v.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
              <span><span className="block text-xl font-semibold">{v.name}</span><span className="text-slate-500">{v.city} · {db.pos.filter((o) => o.vendorId === v.id && E.isReceivable(o)).length} open order(s)</span></span>
              <ArrowRight className="ml-auto h-6 w-6 text-slate-400" />
            </button>
          ))}
        </div>
      )}
      {step === 1 && (
        <div className="space-y-3">
          {db.pos.filter((o) => o.vendorId === vendorId && E.isReceivable(o)).map((o) => (
            <button key={o.id} onClick={() => { setPoId(o.id); setStep(2); }} className="flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-surface p-5 text-left hover:border-brand-400">
              <ShoppingCart className="h-8 w-8 text-brand-700" />
              <span><span className="block text-xl font-semibold">{o.no}</span><span className="text-slate-600">{o.lines.map((l) => `${E.findItem(db, l.itemId)?.name} ${qty(D(l.qty).minus(l.receivedQty), E.findItem(db, l.itemId)?.uom)} pending`).join(' · ')}</span><span className="block text-sm text-slate-500">Due {fmtDate(o.expectedDate)}</span></span>
              <ArrowRight className="ml-auto h-6 w-6 text-slate-400" />
            </button>
          ))}
        </div>
      )}
      {step === 2 && po && (
        <div className="space-y-4">
          {lines.map((l) => {
            const it = E.findItem(db, l.itemId)!;
            const pending = D(l.qty).minus(l.receivedQty);
            const r = recv[l.itemId] ?? { qty: '', lot: '' };
            const over = D(r.qty || 0).gt(pending.times(D(1).plus(D(db.settings.overReceiptTolerancePct).dividedBy(100))));
            return (
              <Card key={l.itemId} className="p-5">
                <p className="text-xl font-semibold">{it.name}</p>
                <p className="text-slate-500">Expected: {qty(pending, it.uom)}</p>
                <div className="mt-3 flex items-center gap-3">
                  <Input className="h-16 max-w-[220px] text-3xl font-semibold" inputMode="decimal" placeholder={pending.toString()} value={r.qty} aria-label={`Quantity received of ${it.name}`}
                    onChange={(e) => setRecv({ ...recv, [l.itemId]: { ...r, qty: e.target.value.replace(/[^0-9.]/g, '') } })} />
                  <span className="text-xl text-slate-600">{it.uom}</span>
                  <Button size="lg" variant="secondary" onClick={() => setRecv({ ...recv, [l.itemId]: { ...r, qty: pending.toString() } })}>All came</Button>
                  <Button size="lg" variant="secondary" aria-label="Speak quantity" onClick={() => listen(l.itemId)} icon={<Mic className="h-5 w-5" />} />
                </div>
                {over && <Notice tone="warn" className="mt-3">That's more than ordered (beyond the {db.settings.overReceiptTolerancePct}% tolerance). Please check the delivery note.</Notice>}
                {it.batchTracked && <Field label="Lot / batch number" className="mt-3"><Input className="h-12 max-w-xs" value={r.lot} onChange={(e) => setRecv({ ...recv, [l.itemId]: { ...r, lot: e.target.value } })} placeholder="Scan or type" /></Field>}
              </Card>
            );
          })}
          <Button size="xl" className="w-full" onClick={() => setStep(3)} disabled={!Object.values(recv).some((r) => D(r.qty || 0).gt(0))}>Next <ArrowRight className="h-5 w-5" /></Button>
        </div>
      )}
      {step === 3 && po && (
        <Card className="p-6">
          <p className="text-xl leading-relaxed text-slate-800">
            You received {Object.entries(recv).filter(([, r]) => D(r.qty || 0).gt(0)).map(([id, r]) => `${qty(r.qty, E.findItem(db, id)?.uom)} ${E.findItem(db, id)?.name}`).join(', ')} from <b>{E.findParty(db, po.vendorId)?.name}</b> for <b>{po.no}</b>.
            {' '}{po.lines.map((l) => { const left = D(l.qty).minus(l.receivedQty).minus(recv[l.itemId]?.qty || 0); return left.gt(0) ? `${qty(left, E.findItem(db, l.itemId)?.uom)} still pending.` : ''; }).join(' ')}
          </p>
          <Button size="xl" className="mt-6 w-full" variant="success" icon={<Check className="h-6 w-6" />} onClick={() => {
            const g = act((c) => E.createGRN(c, { poId: po.id, lines: Object.entries(recv).map(([itemId, r]) => ({ itemId, qty: r.qty, lot: r.lot || undefined })) }));
            if (g) setDone(g.no);
          }}>Confirm</Button>
        </Card>
      )}
    </div>
  );
}

// ─────────────────────────── Vendors

export function Vendors() {
  useTitle('Vendors');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', gstin: '', city: '', phone: '', email: '', leadTimeDays: '5' });
  const rows = db.parties.filter((p) => p.kind === 'vendor' && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <PageHeader title="Vendors" subtitle="Suppliers and their performance" actions={can('settings.manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Add vendor</Button>} />
      <Card>
        <div className="border-b border-slate-100 px-4 py-3"><SearchBox value={q} onChange={setQ} placeholder="Search vendors" /></div>
        <Table rowKey={(v) => v.id} rows={rows} empty={<EmptyState title="No vendors" />} columns={[
          { key: 'n', header: 'Vendor', render: (v) => <span><span className="font-medium text-slate-900">{v.name}</span>{v.msme && <span className="ml-2 rounded bg-sky-50 px-1.5 text-xs text-sky-800">MSME</span>}</span> },
          { key: 'g', header: 'GSTIN', render: (v) => <span className="font-mono text-xs">{v.gstin ?? 'Unregistered'}</span> },
          { key: 's', header: 'State', render: (v) => STATE_CODES[v.stateCode] },
          { key: 'p', header: 'Contact', render: (v) => <span>{v.phone}{v.whatsappOptIn && <span className="ml-1 text-xs text-emerald-700">WhatsApp ✓</span>}</span> },
          { key: 'po', header: 'POs', align: 'right', render: (v) => db.pos.filter((p) => p.vendorId === v.id).length },
          { key: 'q', header: 'QC acceptance', align: 'right', render: (v) => {
            const ls = db.grns.filter((g) => g.vendorId === v.id && g.status !== 'QC pending').flatMap((g) => g.lines);
            const tot = ls.reduce((a, l) => a.plus(l.qty), D(0));
            return tot.gt(0) ? `${ls.reduce((a, l) => a.plus(l.accepted), D(0)).dividedBy(tot).times(100).toFixed(1)}%` : '—';
          } },
        ]} />
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Add vendor" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button onClick={() => { const p = act((c) => E.createParty(c, { kind: 'vendor', name: f.name, gstin: f.gstin || undefined, stateCode: db.company.stateCode, city: f.city, phone: f.phone, email: f.email || undefined, whatsappOptIn: true, leadTimeDays: Number(f.leadTimeDays) || 5 }), (x) => `${x.name} added`); if (p) setOpen(false); }}>Save</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="GSTIN" hint="Checksum is validated; state is taken from it"><Input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} /></Field>
          <Field label="City"><Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
          <Field label="Phone / WhatsApp"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Email"><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Lead time (days)"><Input value={f.leadTimeDays} onChange={(e) => setF({ ...f, leadTimeDays: e.target.value.replace(/\D/g, '') })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
