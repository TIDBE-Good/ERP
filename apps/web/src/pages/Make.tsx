import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Factory, Plus } from 'lucide-react';
import { D } from '@erp/gst-rules';
import { useAction, useCan, useDb } from '@/store/store';
import * as E from '@/domain/engine';
import { Button, Card, CardHeader, EmptyState, Field, Input, KV, Modal, Notice, PageHeader, Select, StatusChip, Table, Timeline } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { fmtDate, fmtDateTime, inr, qty } from '@/lib/format';

export function WOList() {
  useTitle('Work orders');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('new') === '1');
  const fgs = db.items.filter((i) => db.boms.some((b) => b.itemId === i.id));
  const [f, setF] = useState({ itemId: fgs[0]?.id ?? '', qty: '', dueDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
  const reqs = f.itemId && D(f.qty || 0).gt(0) ? E.woRequirements(db, { itemId: f.itemId, qty: f.qty }) : [];
  const close = () => { setOpen(false); setParams({}); };

  return (
    <div>
      <PageHeader title="Work orders" subtitle="Production jobs · Planned → Released → In progress → Completed → Closed"
        actions={<>
          {can('floor.report') && <Button variant="secondary" icon={<Factory className="h-4 w-4" />} onClick={() => navigate('/floor')}>Open shop-floor kiosk</Button>}
          {can('wo.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New work order</Button>}
        </>} />
      <Card>
        <Table rowKey={(w) => w.id} rows={[...db.wos].reverse()} onRowClick={(w) => navigate(`/app/make/orders/${w.id}`)}
          empty={<EmptyState title="No work orders yet" body="Plan a production job for a finished good that has a BOM." />}
          columns={[
            { key: 'n', header: 'Job', render: (w) => <span className="font-medium text-slate-900">{w.no}</span> },
            { key: 'i', header: 'Item', render: (w) => E.findItem(db, w.itemId)?.name },
            { key: 'q', header: 'Planned', align: 'right', render: (w) => qty(w.qty, E.findItem(db, w.itemId)?.uom) },
            { key: 'g', header: 'Good', align: 'right', render: (w) => qty(w.goodQty) },
            { key: 'r', header: 'Rejected', align: 'right', render: (w) => D(w.rejectQty).gt(0) ? <span className="text-red-700">{qty(w.rejectQty)}</span> : '—' },
            { key: 'd', header: 'Due', render: (w) => fmtDate(w.dueDate) },
            { key: 's', header: 'Status', render: (w) => <StatusChip status={w.running ? 'Running' : w.status} /> },
          ]} />
      </Card>
      <Modal open={open} onClose={close} title="New work order" footer={<><Button variant="secondary" onClick={close}>Cancel</Button>
        <Button onClick={() => { const w = act((c) => E.createWO(c, f), (x) => `${x.no} planned`, 'Next: release it to issue material.'); if (w) { close(); navigate(`/app/make/orders/${w.id}`); } }}>Plan job</Button></>}>
        <div className="space-y-3">
          <Field label="Finished good"><Select value={f.itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}>{fgs.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity"><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
            <Field label="Due date"><Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
          </div>
          {reqs.length > 0 && (
            <div className="rounded-lg border border-slate-200">
              <p className="border-b border-slate-100 px-3 py-2 text-sm font-medium text-slate-700">Material availability</p>
              {reqs.map((r) => <div key={r.itemId} className="flex justify-between px-3 py-1.5 text-sm"><span>{E.findItem(db, r.itemId)?.name}</span><span className={r.short ? 'font-medium text-red-700' : 'text-slate-600'}>need {qty(r.need)} · have {qty(r.available)} {r.short ? '✗' : '✓'}</span></div>)}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

export function WODetail() {
  const { id } = useParams();
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const wo = db.wos.find((w) => w.id === id);
  useTitle(wo?.no ?? 'Work order');
  if (!wo) return <Card><EmptyState title="Work order not found" action={<Link to="/app/make/orders"><Button variant="secondary">All jobs</Button></Link>} /></Card>;
  const it = E.findItem(db, wo.itemId)!;
  const reqs = E.woRequirements(db, wo);
  const total = D(wo.goodQty).plus(wo.rejectQty);
  const fgValue = D(wo.goodQty).times(it.stdCost);

  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-3">{wo.no} <StatusChip status={wo.running ? 'Running' : wo.status} /></span>} crumbs={[{ label: 'Work orders', to: '/app/make/orders' }, { label: wo.no }]}
        actions={<>
          {wo.status === 'Planned' && can('wo.release') && <Button onClick={() => act((c) => E.releaseWO(c, wo.id), 'Released — material issued to WIP', 'The job now shows on the shop-floor kiosk.')}>Release & issue material</Button>}
          {wo.status === 'Completed' && can('wo.release') && <Button onClick={() => act((c) => E.closeWO(c, wo.id), 'Job closed')}>Close job</Button>}
          {['Released', 'In progress'].includes(wo.status) && <Link to="/floor"><Button variant="secondary">Report on shop floor</Button></Link>}
        </>} />
      <Notice tone="info" className="mb-5">Production job for {qty(wo.qty, it.uom)} {it.name}, due {fmtDate(wo.dueDate)}. {qty(wo.goodQty)} good and {qty(wo.rejectQty)} rejected so far{total.gt(0) ? ` (${D(wo.rejectQty).dividedBy(total).times(100).toFixed(1)}% rejection)` : ''}.</Notice>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Material (BOM)" subtitle={wo.status === 'Planned' ? 'Availability check before release' : 'Issued to WIP on release'} />
            <Table rowKey={(r) => r.itemId} rows={reqs} columns={[
              { key: 'i', header: 'Material', render: (r) => E.findItem(db, r.itemId)?.name },
              { key: 'n', header: 'Required', align: 'right', render: (r) => qty(r.need, E.findItem(db, r.itemId)?.uom) },
              { key: 'a', header: 'Available now', align: 'right', render: (r) => qty(r.available, E.findItem(db, r.itemId)?.uom) },
              { key: 's', header: '', render: (r) => wo.status === 'Planned' ? <StatusChip status={r.short ? 'Short' : 'OK'} /> : <StatusChip status="Posted" tone="green" /> },
            ]} />
          </Card>
          <Card>
            <CardHeader title="Timeline" />
            <div className="p-5"><Timeline items={[...wo.history].reverse().map((h) => ({ at: fmtDateTime(h.at), title: h.action, by: E.userName(db, h.by), note: h.note }))} /></div>
          </Card>
        </div>
        <div className="space-y-6">
          <Card className="p-5">
            <KV items={[['Item', it.name], ['Planned', qty(wo.qty, it.uom)], ['Good', qty(wo.goodQty, it.uom)], ['Rejected', qty(wo.rejectQty, it.uom)], ['Run time', `${Math.floor(wo.runMinutes / 60)} h ${wo.runMinutes % 60} m`], ['Downtime events', String(wo.downtime.length)]]} />
          </Card>
          {can('item.view_cost') && (
            <Card className="p-5">
              <h3 className="mb-3 font-semibold text-slate-900">Costing</h3>
              <KV items={[['Material issued (actual)', inr(wo.issuedValue)], ['FG at standard', inr(fgValue)], ['Variance', wo.status === 'Completed' || wo.status === 'Closed' ? inr(D(wo.issuedValue).minus(fgValue)) : 'Posted on completion']]} />
            </Card>
          )}
          {wo.rejectReasons.length > 0 && <Card className="p-5"><h3 className="mb-2 font-semibold text-slate-900">Rejections</h3>{wo.rejectReasons.map((r, i) => <p key={i} className="text-sm">{r.qty} × {r.reason}</p>)}</Card>}
          {wo.downtime.length > 0 && <Card className="p-5"><h3 className="mb-2 font-semibold text-slate-900">Downtime</h3>{wo.downtime.map((d, i) => <p key={i} className="text-sm">{fmtDateTime(d.at)} — {d.reason}</p>)}</Card>}
        </div>
      </div>
    </div>
  );
}
