import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { D, STATE_CODES, sum } from '@erp/gst-rules';
import { useAction, useCan, useDb, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import type { LeadStage } from '@/domain/types';
import { Button, Card, EmptyState, Field, Input, Modal, Notice, PageHeader, SearchBox, Select, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, fmtDate, inr, inrCompact, istDayKey, qty, timeAgo } from '@/lib/format';

const STAGES: LeadStage[] = ['New', 'Contacted', 'Quoted', 'Won', 'Lost'];

export function Leads() {
  useTitle('Leads');
  const db = useDb();
  const user = useUser();
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', company: '', phone: '', value: '', nextFollowUp: istDayKey(new Date()), source: 'Phone' });
  const leads = db.leads.filter((l) => user.role !== 'salesperson' || l.ownerId === user.id);
  const today = istDayKey(new Date());
  return (
    <div>
      <PageHeader title="Leads pipeline" subtitle={`${leads.filter((l) => !['Won', 'Lost'].includes(l.stage)).length} open · ${inrCompact(sum(leads.filter((l) => !['Won', 'Lost'].includes(l.stage)).map((l) => l.value)))} in play`}
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New lead</Button>} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {STAGES.map((s, si) => {
          const col = leads.filter((l) => l.stage === s);
          return (
            <div key={s} className="rounded-xl bg-slate-100/70 p-3">
              <div className="mb-2 flex items-center justify-between px-1"><StatusChip status={s} /><span className="text-xs text-slate-500">{col.length} · {inrCompact(sum(col.map((l) => l.value)))}</span></div>
              <div className="space-y-2">
                {col.length === 0 && <p className="px-1 py-4 text-center text-sm text-slate-400">Empty</p>}
                {col.map((l) => (
                  <Card key={l.id} className="p-3">
                    <p className="font-medium text-slate-900">{l.company || l.name}</p>
                    <p className="text-sm text-slate-500">{l.name} · {l.phone}</p>
                    <p className="mt-1 text-sm font-medium tabular-nums">{inr(l.value, { decimals: 0 })}</p>
                    <p className={cn('text-xs', l.nextFollowUp <= today && !['Won', 'Lost'].includes(l.stage) ? 'font-medium text-amber-700' : 'text-slate-500')}>Follow up {fmtDate(l.nextFollowUp)} · {l.source}</p>
                    <div className="mt-2 flex justify-between">
                      <Button size="sm" variant="ghost" disabled={si === 0} aria-label="Move back" onClick={() => act((c) => E.moveLead(c, l.id, STAGES[si - 1]))}><ChevronLeft className="h-4 w-4" /></Button>
                      <Button size="sm" variant="ghost" disabled={si === STAGES.length - 1} aria-label="Move forward" onClick={() => act((c) => E.moveLead(c, l.id, STAGES[si + 1]), `Moved to ${STAGES[si + 1]}`)}><ChevronRight className="h-4 w-4" /></Button>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New lead" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button onClick={() => { if (act((c) => E.createLead(c, f), 'Lead added')) { setOpen(false); setF({ ...f, name: '', company: '', phone: '', value: '' }); } }}>Save</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Contact name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Company"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Expected value ₹"><Input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
          <Field label="Next follow-up"><Input type="date" value={f.nextFollowUp} onChange={(e) => setF({ ...f, nextFollowUp: e.target.value })} /></Field>
          <Field label="Source"><Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{['Phone', 'WhatsApp', 'IndiaMART', 'Website', 'Referral', 'Trade fair'].map((s) => <option key={s}>{s}</option>)}</Select></Field>
        </div>
      </Modal>
    </div>
  );
}

export function SalesOrders() {
  useTitle('Sales orders');
  const db = useDb();
  const user = useUser();
  const can = useCan();
  const act = useAction();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('new') === '1');
  const customers = db.parties.filter((p) => p.kind === 'customer' && (user.role !== 'salesperson' || !p.salespersonId || p.salespersonId === user.id));
  const [custId, setCustId] = useState('');
  const [lines, setLines] = useState([{ itemId: '', qty: '', discountPct: '0' }]);
  const fg = db.items.filter((i) => i.type === 'FG');
  const rows = [...db.sos].reverse().filter((s) => user.role !== 'salesperson' || s.createdBy === user.id);
  const valid = lines.filter((l) => l.itemId && D(l.qty || 0).gt(0));
  const pv = custId && valid.length ? E.billPreview(db, custId, valid) : null;
  const cust = E.findParty(db, custId);
  const lim = E.discountLimit(db, user.role);
  const close = () => { setOpen(false); setParams({}); };

  return (
    <div>
      <PageHeader title="Sales orders" subtitle="Credit check and discount limits run on every order"
        actions={can('so.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New sales order</Button>} />
      <Card>
        <Table rowKey={(s) => s.id} rows={rows} empty={<EmptyState title="No sales orders yet" action={can('so.create') && <Button onClick={() => setOpen(true)}>New sales order</Button>} />}
          columns={[
            { key: 'n', header: 'Order', render: (s) => <span className="font-medium text-slate-900">{s.no}</span> },
            { key: 'c', header: 'Customer', render: (s) => E.findParty(db, s.customerId)?.name },
            { key: 'i', header: 'Items', render: (s) => <span className="text-slate-500">{s.lines.map((l) => `${l.qty} × ${E.findItem(db, l.itemId)?.name}${D(l.discountPct).gt(0) ? ` (−${l.discountPct}%)` : ''}`).join(', ')}</span> },
            { key: 't', header: 'Total', align: 'right', render: (s) => inr(s.grandTotal) },
            { key: 'b', header: 'By', render: (s) => <span>{E.userName(db, s.createdBy)}<span className="block text-xs text-slate-500">{timeAgo(s.createdAt)}</span></span> },
            { key: 's', header: 'Status', render: (s) => <span title={s.approvalReasons.join('\n')}><StatusChip status={s.status} /></span> },
            { key: 'a', header: '', align: 'right', render: (s) => s.status === 'Confirmed' && can('pos.bill')
              ? <Button size="sm" variant="secondary" onClick={() => { const inv = act((c) => E.invoiceFromSO(c, s.id), (i) => `Invoice ${i.no} finalized`); if (inv) navigate(`/app/bill/invoices/${inv.id}`); }}>Create invoice</Button>
              : s.invoiceId ? <Button size="sm" variant="ghost" onClick={() => navigate(`/app/bill/invoices/${s.invoiceId}`)}>View invoice</Button> : null },
          ]} />
      </Card>
      <Modal open={open} onClose={close} title="New sales order" wide footer={<><Button variant="secondary" onClick={close}>Cancel</Button>
        <Button disabled={!pv} onClick={() => { const so = act((c) => E.createSO(c, { customerId: custId, lines: valid }), (s) => `${s.no} — ${s.status}`); if (so) { close(); setLines([{ itemId: '', qty: '', discountPct: '0' }]); setCustId(''); } }}>Create order</Button></>}>
        <div className="space-y-4">
          <Field label="Customer" hint={cust ? `${cust.gstin ?? 'Unregistered'} · ${STATE_CODES[cust.stateCode]} · credit limit ${inr(cust.creditLimit ?? 0, { decimals: 0 })} · outstanding ${inr(E.customerOutstanding(db, cust.id))}` : undefined}>
            <Select value={custId} onChange={(e) => setCustId(e.target.value)}><option value="">Choose customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          {lines.map((l, i) => {
            const it = E.findItem(db, l.itemId);
            const avail = it ? E.availableQty(db, it.id) : null;
            return (
              <div key={i} className="grid grid-cols-12 items-start gap-2">
                <div className="col-span-6"><Select value={l.itemId} aria-label="Item" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, itemId: e.target.value } : x))}><option value="">Item…</option>{fg.map((x) => <option key={x.id} value={x.id}>{x.name} — {inr(x.salePrice)}</option>)}</Select>
                  {it && avail && <p className={cn('mt-0.5 text-xs', avail.lt(l.qty || 0) ? 'text-red-700' : 'text-slate-500')}>{qty(avail, it.uom)} available to promise</p>}</div>
                <Input className="col-span-2" placeholder="Qty" inputMode="decimal" aria-label="Quantity" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, qty: e.target.value.replace(/[^0-9.]/g, '') } : x))} />
                <div className="col-span-3"><Input placeholder="Disc %" inputMode="decimal" aria-label="Discount percent" value={l.discountPct} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, discountPct: e.target.value.replace(/[^0-9.]/g, '') } : x))} />
                  {D(l.discountPct || 0).gt(lim) && <p className="mt-0.5 text-xs text-amber-700">Above your {lim}% limit → approval</p>}</div>
                <Button className="col-span-1" variant="ghost" aria-label="Remove" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            );
          })}
          <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => setLines([...lines, { itemId: '', qty: '', discountPct: '0' }])}>Add item</Button>
          {pv && cust && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <div className="flex justify-between"><span>Taxable</span><span>{inr(pv.totals.taxable)}</span></div>
              <div className="flex justify-between"><span>{pv.intraState ? 'CGST + SGST' : 'IGST'}</span><span>{inr(pv.totals.tax)}</span></div>
              <div className="flex justify-between font-semibold"><span>Total</span><span>{inr(pv.totals.grandTotal)}</span></div>
              {cust.creditLimit && E.customerOutstanding(db, cust.id).plus(pv.totals.grandTotal).gt(cust.creditLimit) && <Notice tone="warn" className="mt-2">This order takes the customer over their credit limit — it will go to a Manager for approval.</Notice>}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

export function Customers() {
  useTitle('Customers');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const user = useUser();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', gstin: '', city: '', phone: '', email: '', creditLimit: '50000', creditDays: '30' });
  const rows = db.parties.filter((p) => p.kind === 'customer' && (user.role !== 'salesperson' || !p.salespersonId || p.salespersonId === user.id) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <PageHeader title="Customers" actions={can('settings.manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Add customer</Button>} />
      <Card>
        <div className="border-b border-slate-100 px-4 py-3"><SearchBox value={q} onChange={setQ} placeholder="Search customers" /></div>
        <Table rowKey={(c) => c.id} rows={rows} empty={<EmptyState title="No customers" />} columns={[
          { key: 'n', header: 'Customer', render: (c) => <span className="font-medium text-slate-900">{c.name}</span> },
          { key: 'g', header: 'GSTIN', render: (c) => <span className="font-mono text-xs">{c.gstin ?? 'Unregistered (B2C)'}</span> },
          { key: 's', header: 'State', render: (c) => STATE_CODES[c.stateCode] },
          { key: 'sp', header: 'Salesperson', render: (c) => c.salespersonId ? E.userName(db, c.salespersonId) : '—' },
          { key: 'cl', header: 'Credit limit', align: 'right', render: (c) => c.creditLimit ? inr(c.creditLimit, { decimals: 0 }) : '—' },
          { key: 'o', header: 'Outstanding', align: 'right', render: (c) => { const o = E.customerOutstanding(db, c.id); return <span className={cn(c.creditLimit && o.gt(c.creditLimit) && 'font-medium text-red-700')}>{inr(o)}</span>; } },
          { key: 'inv', header: 'Invoices', align: 'right', render: (c) => db.invoices.filter((i) => i.customerId === c.id).length },
        ]} />
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Add customer" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button onClick={() => { if (act((c) => E.createParty(c, { kind: 'customer', name: f.name, gstin: f.gstin || undefined, stateCode: db.company.stateCode, city: f.city, phone: f.phone, email: f.email || undefined, whatsappOptIn: true, creditLimit: f.creditLimit, creditDays: Number(f.creditDays) }), (x) => `${x.name} added`)) setOpen(false); }}>Save</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="GSTIN (blank for B2C)"><Input value={f.gstin} maxLength={15} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></Field>
          <Field label="City"><Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
          <Field label="Phone / WhatsApp"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Email"><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Credit limit ₹"><Input value={f.creditLimit} onChange={(e) => setF({ ...f, creditLimit: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
          <Field label="Credit days"><Input value={f.creditDays} onChange={(e) => setF({ ...f, creditDays: e.target.value.replace(/\D/g, '') })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
