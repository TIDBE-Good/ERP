import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, FileText, Search } from 'lucide-react';
import { useCan, useDb, useStore } from '@/store/store';
import { NAV } from './nav';
import { findParty, findItem } from '@/domain/engine';
import { cn, inr } from '@/lib/format';

interface Hit { label: string; sub: string; to: string; kind: string }

export function CommandBar() {
  const open = useStore((s) => s.commandOpen);
  const setOpen = useStore((s) => s.setCommand);
  const db = useDb();
  const can = useCan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setQ(''); setSel(0); setTimeout(() => inputRef.current?.focus(), 10); } }, [open]);

  const hits = useMemo<Hit[]>(() => {
    const t = q.trim().toLowerCase();
    const pages: Hit[] = NAV.flatMap((g) => g.links.filter((l) => can(l.perm)).map((l) => ({ label: l.label, sub: `${g.label}${l.simple ? ` · ${l.simple}` : ''}`, to: l.to, kind: 'Go to' })));
    const actions: Hit[] = [
      can('po.create') && { label: 'New purchase order', sub: 'Buy', to: '/app/buy/orders/new', kind: 'Action' },
      can('grn.create') && { label: 'Materials arrived (receive goods)', sub: 'Buy', to: '/app/buy/receive', kind: 'Action' },
      can('pos.bill') && { label: 'Make a bill', sub: 'Billing counter', to: '/pos', kind: 'Action' },
      can('so.create') && { label: 'New sales order', sub: 'Sell', to: '/app/sell/orders?new=1', kind: 'Action' },
      can('wo.create') && { label: 'New work order', sub: 'Make', to: '/app/make/orders?new=1', kind: 'Action' },
    ].filter(Boolean) as Hit[];
    if (!t) return [...actions, ...pages].slice(0, 12);
    const records: Hit[] = [
      ...(can('purchase.view') ? db.pos.map((p) => ({ label: p.no, sub: `PO · ${findParty(db, p.vendorId)?.name} · ${inr(p.grandTotal)} · ${p.status}`, to: `/app/buy/orders/${p.id}`, kind: 'Record' })) : []),
      ...(can('invoice.view') ? db.invoices.map((i) => ({ label: i.no, sub: `Invoice · ${i.customerName} · ${inr(i.grandTotal)}`, to: `/app/bill/invoices/${i.id}`, kind: 'Record' })) : []),
      ...(can('wo.view') ? db.wos.map((w) => ({ label: w.no, sub: `Work order · ${findItem(db, w.itemId)?.name} · ${w.status}`, to: `/app/make/orders/${w.id}`, kind: 'Record' })) : []),
      ...(can('stock.view') ? db.items.map((i) => ({ label: i.name, sub: `Item · ${i.code} · HSN ${i.hsn}`, to: `/app/stock/items?q=${encodeURIComponent(i.code)}`, kind: 'Record' })) : []),
      ...(can('customer.view') ? db.parties.filter((p) => p.kind === 'customer').map((p) => ({ label: p.name, sub: `Customer · ${p.city}`, to: `/app/sell/customers?q=${encodeURIComponent(p.name)}`, kind: 'Record' })) : []),
      ...(can('purchase.view') ? db.parties.filter((p) => p.kind === 'vendor').map((p) => ({ label: p.name, sub: `Vendor · ${p.city}`, to: `/app/buy/vendors?q=${encodeURIComponent(p.name)}`, kind: 'Record' })) : []),
    ];
    return [...actions, ...pages, ...records].filter((h) => `${h.label} ${h.sub}`.toLowerCase().includes(t)).slice(0, 14);
  }, [q, db, can]);

  if (!open) return null;
  const go = (h: Hit) => { setOpen(false); navigate(h.to); };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink-950/50 p-4 pt-[12vh]" onMouseDown={() => setOpen(false)}>
      <div className="w-full max-w-xl overflow-hidden rounded-xl bg-surface shadow-2xl" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command bar">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4">
          <Search className="h-5 w-5 text-slate-400" />
          <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Search records, screens and actions…"
            className="h-14 flex-1 bg-transparent text-base outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              if (e.key === 'Enter' && hits[sel]) go(hits[sel]);
            }} />
          <kbd className="rounded border border-slate-200 px-1.5 text-xs text-slate-500">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {hits.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No matches. Try a PO number, item name or customer.</li>}
          {hits.map((h, i) => (
            <li key={`${h.to}-${i}`}>
              <button onMouseEnter={() => setSel(i)} onClick={() => go(h)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left', i === sel ? 'bg-brand-50' : '')}>
                <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{h.label}</span>
                  <span className="block truncate text-xs text-slate-500">{h.sub}</span>
                </span>
                <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{h.kind}</span>
                {i === sel && <ArrowRight className="h-4 w-4 text-brand-700" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
