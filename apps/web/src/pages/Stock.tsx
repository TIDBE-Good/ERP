import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, ShoppingCart } from 'lucide-react';
import { D, sum } from '@erp/gst-rules';
import { useAction, useCan, useDb } from '@/store/store';
import * as E from '@/domain/engine';
import { ITEM_TYPE_LABEL, type ItemType } from '@/domain/types';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, SearchBox, Select, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, downloadFile, fmtDateTime, inr, qty, toCsv } from '@/lib/format';

export function Items() {
  useTitle('Items & stock');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [type, setType] = useState<'' | ItemType>('');
  const lowOnly = params.get('filter') === 'low';
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [os, setOs] = useState({ qty: '', rate: '' });
  const [f, setF] = useState({ code: '', name: '', type: 'RM' as ItemType, hsn: '', gstRate: '18', uom: 'pcs', reorderLevel: '0', stdCost: '0', salePrice: '0', barcode: '', batchTracked: false });
  const showCost = can('item.view_cost');

  const low = E.lowStockItems(db);
  const rows = useMemo(() => db.items.filter((i) =>
    (!q || `${i.name} ${i.code} ${i.barcode}`.toLowerCase().includes(q.toLowerCase())) && (!type || i.type === type) && (!lowOnly || low.some((l) => l.id === i.id))), [db, q, type, lowOnly, low]);
  const total = sum(rows.map((i) => E.stockValue(db, i.id)));

  const draftPRs = () => act((c) => E.createPR(c, {
    lines: low.filter((i) => i.type !== 'FG').map((i) => ({ itemId: i.id, qty: D(i.reorderLevel).times(2).minus(E.availableQty(c.db, i.id)).ceil().toString() })),
    reason: 'Low-stock list (one click)' }), (p) => `${p.no} created — ${p.status}`);

  const selItem = sel ? E.findItem(db, sel) : undefined;

  return (
    <div>
      <PageHeader title="Items & stock" subtitle={`${rows.length} items${showCost ? ` · stock value ${inr(total, { decimals: 0 })} (weighted average)` : ''}`}
        actions={<>
          {can('pr.create') && low.some((i) => i.type !== 'FG') && <Button variant="secondary" icon={<ShoppingCart className="h-4 w-4" />} onClick={draftPRs}>Create PR for {low.filter((i) => i.type !== 'FG').length} low-stock items</Button>}
          {can('settings.manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New item</Button>}
        </>} />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <SearchBox value={q} onChange={setQ} placeholder="Name, code or barcode" />
          <Select className="w-48" value={type} onChange={(e) => setType(e.target.value as ItemType | '')} aria-label="Item type">
            <option value="">All types</option>{Object.entries(ITEM_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={lowOnly} onChange={(e) => setParams(e.target.checked ? { filter: 'low' } : {})} className="h-4 w-4 rounded" /> Low stock only</label>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => downloadFile('stock.csv', toCsv(rows.map((i) => ({ code: i.code, name: i.name, uom: i.uom, on_hand: E.stockQty(db, i.id).toString(), qc_hold: E.stockQty(db, i.id, 'QC').toString(), reserved: E.reservedQty(db, i.id).toString(), available: E.availableQty(db, i.id).toString(), ...(showCost ? { avg_cost: E.avgCost(db, i.id).toFixed(2), value: E.stockValue(db, i.id).toFixed(2) } : {}) }))), 'text/csv')}>Export CSV</Button>
        </div>
        <Table rowKey={(i) => i.id} rows={rows} onRowClick={(i) => setSel(i.id)}
          empty={<EmptyState title={db.items.length ? 'No items match' : 'No items yet'} body={db.items.length ? undefined : 'Add your items (or import them) to start tracking stock.'} />}
          columns={[
            { key: 'n', header: 'Item', render: (i) => <span><span className="font-medium text-slate-900">{i.name}</span><span className="block text-xs text-slate-500">{i.code} · HSN {i.hsn} · {ITEM_TYPE_LABEL[i.type]}</span></span> },
            { key: 'oh', header: 'On hand', align: 'right', render: (i) => qty(E.stockQty(db, i.id), i.uom) },
            { key: 'qc', header: 'QC hold', align: 'right', render: (i) => { const v = E.stockQty(db, i.id, 'QC'); return v.gt(0) ? <span className="text-amber-700">{qty(v, i.uom)}</span> : <span className="text-slate-400">—</span>; } },
            { key: 'rs', header: 'Reserved', align: 'right', render: (i) => { const v = E.reservedQty(db, i.id); return v.gt(0) ? qty(v, i.uom) : <span className="text-slate-400">—</span>; } },
            { key: 'av', header: 'Available', align: 'right', render: (i) => <b className="text-slate-900">{qty(E.availableQty(db, i.id), i.uom)}</b> },
            ...(showCost ? [
              { key: 'c', header: 'Avg cost', align: 'right' as const, render: (i: typeof rows[number]) => inr(E.avgCost(db, i.id)) },
              { key: 'v', header: 'Value', align: 'right' as const, render: (i: typeof rows[number]) => inr(E.stockValue(db, i.id), { decimals: 0 }) },
            ] : []),
            { key: 'p', header: 'Sale price', align: 'right', render: (i) => inr(i.salePrice) },
            { key: 's', header: '', render: (i) => low.some((l) => l.id === i.id) ? <StatusChip status={E.availableQty(db, i.id).lte(0) ? 'Out of stock' : 'Low stock'} /> : <StatusChip status="OK" /> },
          ]} />
      </Card>

      <Modal open={!!selItem} onClose={() => setSel(null)} title={selItem?.name ?? ''} wide>
        {selItem && <>
          <p className="mb-3 text-sm text-slate-500">{selItem.code} · barcode {selItem.barcode || '—'} · GST {selItem.gstRate}% · reorder at {qty(selItem.reorderLevel, selItem.uom)}{selItem.batchTracked ? ' · batch tracked' : ''}</p>
          {db.boms.find((b) => b.itemId === selItem.id) && <p className="mb-3 text-sm"><b>BOM v{db.boms.find((b) => b.itemId === selItem.id)!.version}:</b> {db.boms.find((b) => b.itemId === selItem.id)!.lines.map((l) => `${l.qty} ${E.findItem(db, l.itemId)?.uom} ${E.findItem(db, l.itemId)?.name}`).join(' · ')}</p>}
          {can('settings.manage') && (
            <div className="mb-4 rounded-lg border border-slate-200 p-3">
              <p className="text-sm font-semibold text-slate-700">Add opening stock</p>
              <p className="text-xs text-slate-500">For stock already on the shelf when you start. Posts Dr {E.inventoryAccount(selItem)} / Cr Opening Balance Equity.</p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <Field label={`Quantity (${selItem.uom})`}><Input className="w-32" inputMode="decimal" value={os.qty} onChange={(e) => setOs({ ...os, qty: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
                <Field label="Cost per unit ₹"><Input className="w-32" inputMode="decimal" placeholder={selItem.stdCost} value={os.rate} onChange={(e) => setOs({ ...os, rate: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
                <Button disabled={!D(os.qty || 0).gt(0)} onClick={() => { if (act((c) => E.openingStock(c, selItem.id, os.qty, os.rate || selItem.stdCost), `Opening stock added: ${os.qty} ${selItem.uom}`)) setOs({ qty: '', rate: '' }); }}>Add</Button>
              </div>
            </div>
          )}
          <h4 className="mb-2 text-sm font-semibold text-slate-700">Movement timeline</h4>
          <div className="max-h-96 overflow-y-auto rounded-lg border border-slate-200">
            <Table rowKey={(m) => m.id} rows={[...db.movements.filter((m) => m.itemId === selItem.id)].reverse()} columns={[
              { key: 'a', header: 'When', render: (m) => fmtDateTime(m.at) },
              { key: 't', header: 'Type', render: (m) => m.type.replace(/_/g, ' ').toLowerCase() },
              { key: 'l', header: 'Location', render: (m) => m.location === 'QC' ? 'QC hold' : 'Main store' },
              { key: 'r', header: 'Ref', render: (m) => m.ref },
              { key: 'q', header: 'Qty', align: 'right', render: (m) => <span className={cn(D(m.qty).isNegative() ? 'text-red-700' : 'text-emerald-700')}>{D(m.qty).gt(0) ? '+' : ''}{qty(m.qty)}</span> },
            ]} />
          </div>
        </>}
      </Modal>

      <Modal open={open} onClose={() => setOpen(false)} title="New item" wide footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button onClick={() => { const it = act((c) => E.createItem(c, f), (x) => `${x.code} created`); if (it) setOpen(false); }}>Save item</Button></>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Code"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ItemType })}>{Object.entries(ITEM_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="HSN / SAC"><Input value={f.hsn} onChange={(e) => setF({ ...f, hsn: e.target.value.replace(/\D/g, '') })} maxLength={8} /></Field>
          <Field label="GST rate %"><Select value={f.gstRate} onChange={(e) => setF({ ...f, gstRate: e.target.value })}>{['0', '5', '18', '40'].map((r) => <option key={r}>{r}</option>)}</Select></Field>
          <Field label="Unit"><Select value={f.uom} onChange={(e) => setF({ ...f, uom: e.target.value })}>{['pcs', 'kg', 'g', 'ltr', 'm', 'box', 'set'].map((u) => <option key={u}>{u}</option>)}</Select></Field>
          <Field label="Reorder level"><Input value={f.reorderLevel} inputMode="decimal" onChange={(e) => setF({ ...f, reorderLevel: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
          <Field label="Standard cost ₹"><Input value={f.stdCost} inputMode="decimal" onChange={(e) => setF({ ...f, stdCost: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
          <Field label="Sale price ₹"><Input value={f.salePrice} inputMode="decimal" onChange={(e) => setF({ ...f, salePrice: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
          <Field label="Barcode"><Input value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></Field>
          <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" checked={f.batchTracked} onChange={(e) => setF({ ...f, batchTracked: e.target.checked })} className="h-4 w-4" /> Batch tracked</label>
        </div>
      </Modal>
    </div>
  );
}

export function StockLedger() {
  useTitle('Stock ledger');
  const db = useDb();
  const [item, setItem] = useState('');
  const rows = [...db.movements].reverse().filter((m) => !item || m.itemId === item);
  return (
    <div>
      <PageHeader title="Stock ledger" subtitle="Append-only: every receipt, issue and sale is one row. Corrections are new rows, never edits." />
      <Card>
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <Select className="w-72" value={item} onChange={(e) => setItem(e.target.value)} aria-label="Filter by item">
            <option value="">All items</option>{db.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
          <span className="text-sm text-slate-500">{rows.length} movements</span>
        </div>
        <Table rowKey={(m) => m.id} rows={rows.slice(0, 300)} empty={<EmptyState title="No stock movements yet" />} columns={[
          { key: 's', header: '#', render: (m) => <span className="text-slate-400">{m.seq}</span> },
          { key: 'a', header: 'When', render: (m) => fmtDateTime(m.at) },
          { key: 'i', header: 'Item', render: (m) => E.findItem(db, m.itemId)?.name },
          { key: 't', header: 'Movement', render: (m) => m.type.replace(/_/g, ' ').toLowerCase() },
          { key: 'l', header: 'Location', render: (m) => m.location === 'QC' ? 'QC hold' : 'Main store' },
          { key: 'r', header: 'Reference', render: (m) => m.ref },
          { key: 'b', header: 'By', render: (m) => E.userName(db, m.by) },
          { key: 'q', header: 'Qty', align: 'right', render: (m) => <span className={cn(D(m.qty).isNegative() ? 'text-red-700' : 'text-emerald-700')}>{D(m.qty).gt(0) ? '+' : ''}{qty(m.qty, E.findItem(db, m.itemId)?.uom)}</span> },
        ]} />
        {rows.length > 300 && <p className="border-t border-slate-100 px-4 py-2 text-sm text-slate-500">Showing latest 300 of {rows.length}. Filter by item to narrow down.</p>}
      </Card>
    </div>
  );
}
