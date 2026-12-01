import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Banknote, CreditCard, Landmark, Minus, Plus, Printer, ScanBarcode, Smartphone, Trash2, User, Wallet, X } from 'lucide-react';
import { D, STATE_CODES, sum } from '@erp/gst-rules';
import { useAction, useDb, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import type { Invoice, PaymentMode } from '@/domain/types';
import { Button, Field, Input, Modal, Notice, Select, ThemeToggle } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, fmtDateTime, inr, qty } from '@/lib/format';

interface CartLine { itemId: string; qty: string; discountPct: string }
const DENOMS = ['500', '200', '100', '50', '20', '10', '5', '2', '1'];
const MODES: { mode: PaymentMode; icon: typeof Banknote }[] = [
  { mode: 'Cash', icon: Banknote }, { mode: 'UPI', icon: Smartphone }, { mode: 'Card', icon: CreditCard }, { mode: 'Bank', icon: Landmark }, { mode: 'Credit', icon: Wallet },
];

export default function POS() {
  useTitle('Billing counter');
  const db = useDb();
  const user = useUser();
  const act = useAction();
  const shift = E.openShiftFor(db, db.company.counter);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  const [custOpen, setCustOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  const [openingCash, setOpeningCash] = useState('5000');
  const searchRef = useRef<HTMLInputElement>(null);
  const sellable = db.items.filter((i) => i.type === 'FG' || D(i.salePrice).gt(0));

  const results = useMemo(() => {
    const t = search.trim().toLowerCase();
    if (!t) return [];
    return sellable.filter((i) => `${i.name} ${i.code} ${i.barcode} ${i.aliases.join(' ')}`.toLowerCase().includes(t)).slice(0, 6);
  }, [search, sellable]);

  const add = (itemId: string, n = '1') => {
    setCart((c) => c.some((l) => l.itemId === itemId) ? c.map((l) => l.itemId === itemId ? { ...l, qty: D(l.qty).plus(n).toString() } : l) : [...c, { itemId, qty: n, discountPct: '0' }]);
    setSearch('');
    searchRef.current?.focus();
  };

  const pv = cart.length ? E.billPreview(db, customerId, cart) : null;
  const cust = E.findParty(db, customerId);
  const lim = E.discountLimit(db, user.role);
  const needsPin = cart.some((l) => D(l.discountPct || 0).gt(lim));

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); setCustOpen(true); }
      if (e.key === 'F9' && cart.length && shift) { e.preventDefault(); setPayOpen(true); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [cart.length, shift]);

  const shiftInv = shift ? db.invoices.filter((i) => i.shiftId === shift.id) : [];

  return (
    <div className="flex h-screen flex-col bg-slate-100">
      <header className="flex h-16 shrink-0 items-center gap-4 bg-ink-900 px-5 text-white">
        <Link to="/app" className="flex items-center gap-2 text-ink-300 hover:text-white"><ArrowLeft className="h-5 w-5" /> Back</Link>
        <span className="text-lg font-semibold">Billing counter {db.company.counter}</span>
        {shift ? <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-sm text-emerald-300">Shift open · {shiftInv.length} {shiftInv.length === 1 ? 'bill' : 'bills'} · {inr(sum(shiftInv.map((i) => i.grandTotal)), { decimals: 0 })}</span>
          : <span className="rounded-full bg-amber-500/20 px-3 py-1 text-sm text-amber-300">Shift closed</span>}
        <span className="ml-auto text-sm text-ink-300">{user.name}</span>
        <ThemeToggle onDark />
        {shift && <Button size="sm" variant="secondary" onClick={() => setCloseOpen(true)}>Close shift</Button>}
      </header>

      {!shift ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-surface p-8 shadow-sm">
            <h1 className="text-2xl font-semibold">Open shift</h1>
            <p className="mt-1 text-slate-500">Count the cash in the drawer before you start billing.</p>
            <Field label="Opening cash ₹" className="mt-5"><Input className="h-14 text-2xl" inputMode="decimal" value={openingCash} onChange={(e) => setOpeningCash(e.target.value.replace(/[^0-9.]/g, ''))} /></Field>
            <Button size="xl" className="mt-5 w-full" onClick={() => act((c) => E.openShift(c, openingCash), 'Shift opened')}>Open shift</Button>
            {db.shifts.some((s) => s.status === 'Variance pending') && <Notice tone="warn" className="mt-4">A previous shift has a cash variance waiting for Manager sign-off.</Notice>}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4 p-4">
          <section className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="relative">
              <ScanBarcode className="absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-slate-400" />
              <Input ref={searchRef} autoFocus className="h-14 pl-14 text-lg" placeholder="Scan barcode or type item name / code…" value={search} aria-label="Scan or search item"
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const exact = sellable.find((i) => i.barcode === search.trim() || i.code.toLowerCase() === search.trim().toLowerCase());
                  if (exact) add(exact.id); else if (results.length === 1) add(results[0].id);
                }} />
              {results.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-lg">
                  {results.map((i) => (
                    <li key={i.id}><button onClick={() => add(i.id)} className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-brand-50">
                      <span><span className="font-medium">{i.name}</span><span className="block text-xs text-slate-500">{i.code} · {qty(E.availableQty(db, i.id), i.uom)} in stock</span></span>
                      <span className="font-semibold tabular-nums">{inr(i.salePrice)}</span>
                    </button></li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {sellable.filter((i) => i.type === 'FG').concat(sellable.filter((i) => i.type !== 'FG').slice(0, 2)).map((i) => (
                <button key={i.id} onClick={() => add(i.id)} className="min-h-[64px] rounded-xl border border-slate-200 bg-surface p-3 text-left hover:border-brand-400">
                  <span className="block truncate text-sm font-medium">{i.name}</span><span className="text-sm tabular-nums text-slate-600">{inr(i.salePrice)}/{i.uom}</span>
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-surface">
              {cart.length === 0 ? <div className="flex h-full flex-col items-center justify-center p-10 text-center text-slate-500"><ScanBarcode className="mb-3 h-12 w-12" /><p className="text-lg">Scan an item to start a bill</p><p className="text-sm">F2 customer · F9 pay</p></div> : (
                <table className="w-full text-[15px]">
                  <thead><tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-2">Item</th><th className="px-2 py-2 text-center">Qty</th><th className="px-2 py-2 text-right">Rate</th><th className="px-2 py-2 text-right">Disc %</th><th className="px-2 py-2 text-right">GST</th><th className="px-4 py-2 text-right">Amount</th><th /></tr></thead>
                  <tbody>
                    {cart.map((l, idx) => {
                      const it = E.findItem(db, l.itemId)!;
                      const line = pv?.totals.lines[idx];
                      const short = E.availableQty(db, it.id).lt(l.qty);
                      return (
                        <tr key={l.itemId} className="border-b border-slate-50">
                          <td className="px-4 py-3"><span className="font-medium">{it.name}</span><span className={cn('block text-xs', short ? 'text-red-600' : 'text-slate-500')}>HSN {it.hsn}{short ? ` · only ${qty(E.availableQty(db, it.id), it.uom)} in stock` : ''}</span></td>
                          <td className="px-2 py-3"><div className="flex items-center justify-center gap-1">
                            <button className="rounded-lg border p-2" aria-label="Decrease" onClick={() => setCart(cart.map((x) => x.itemId === l.itemId ? { ...x, qty: D(x.qty).minus(1).gt(0) ? D(x.qty).minus(1).toString() : x.qty } : x))}><Minus className="h-4 w-4" /></button>
                            <input className="w-14 rounded-lg border border-slate-200 py-1.5 text-center tabular-nums" value={l.qty} aria-label="Quantity" onChange={(e) => setCart(cart.map((x) => x.itemId === l.itemId ? { ...x, qty: e.target.value.replace(/[^0-9.]/g, '') || '0' } : x))} />
                            <button className="rounded-lg border p-2" aria-label="Increase" onClick={() => add(l.itemId)}><Plus className="h-4 w-4" /></button>
                          </div></td>
                          <td className="px-2 py-3 text-right tabular-nums text-slate-600" title="Prices are read-only at the counter">{inr(it.salePrice)}</td>
                          <td className="px-2 py-3 text-right"><input className={cn('w-14 rounded-lg border py-1.5 text-center tabular-nums', D(l.discountPct || 0).gt(lim) ? 'border-amber-400 bg-amber-50' : 'border-slate-200')} value={l.discountPct} aria-label="Discount percent"
                            onChange={(e) => setCart(cart.map((x) => x.itemId === l.itemId ? { ...x, discountPct: e.target.value.replace(/[^0-9.]/g, '') } : x))} /></td>
                          <td className="px-2 py-3 text-right text-slate-600">{it.gstRate}%</td>
                          <td className="px-4 py-3 text-right font-medium tabular-nums">{line ? inr(line.total) : ''}</td>
                          <td className="pr-3"><button aria-label="Remove" className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setCart(cart.filter((x) => x.itemId !== l.itemId))}><Trash2 className="h-4 w-4" /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <aside className="flex w-[360px] shrink-0 flex-col rounded-2xl bg-surface p-5">
            <button onClick={() => setCustOpen(true)} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:border-brand-400">
              <User className="h-5 w-5 text-slate-500" />
              <span className="min-w-0 flex-1"><span className="block font-medium">{cust?.name ?? 'Walk-in customer'}</span><span className="block truncate text-xs text-slate-500">{cust ? `${cust.gstin ?? 'Unregistered'} · ${STATE_CODES[cust.stateCode]}` : 'B2C · press F2 to add a customer'}</span></span>
            </button>
            {pv && <p className="mt-2 text-xs text-slate-500">Place of supply: {STATE_CODES[pv.posStateCode]} → {pv.intraState ? 'CGST + SGST' : 'IGST'}</p>}
            <div className="mt-auto space-y-1.5 text-[15px]">
              <Row k="Taxable value" v={inr(pv?.totals.taxable ?? 0)} />
              {(!pv || pv.intraState) ? <><Row k="CGST" v={inr(pv?.totals.cgst ?? 0)} /><Row k="SGST" v={inr(pv?.totals.sgst ?? 0)} /></> : <Row k="IGST" v={inr(pv.totals.igst)} />}
              <Row k="Round off" v={inr(pv?.totals.roundOff ?? 0)} />
              <div className="flex items-baseline justify-between border-t border-slate-100 pt-3"><span className="text-lg font-semibold">Total</span><span className="text-4xl font-bold tabular-nums">{inr(pv?.totals.grandTotal ?? 0, { decimals: 0 })}</span></div>
            </div>
            {needsPin && <Notice tone="warn" className="mt-3">Discount above your {lim}% limit needs a Manager PIN at payment.</Notice>}
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Button variant="secondary" size="lg" onClick={() => { setCart([]); setCustomerId(null); }} disabled={!cart.length}>Clear</Button>
              <Button size="lg" className="col-span-2 h-14 text-lg" disabled={!cart.length} onClick={() => setPayOpen(true)}>Pay (F9)</Button>
            </div>
          </aside>
        </div>
      )}

      <CustomerPicker open={custOpen} onClose={() => setCustOpen(false)} onPick={(id) => { setCustomerId(id); setCustOpen(false); }} />
      {pv && <PayModal open={payOpen} onClose={() => setPayOpen(false)} total={pv.totals.grandTotal} allowCredit={!!cust} needsPin={needsPin}
        onFinalize={(payments, pin) => {
          const inv = act((c) => E.finalizeInvoice(c, { customerId, lines: cart, payments, managerPin: pin }), (i) => `Bill ${i.no} finalized`);
          if (inv) { setPayOpen(false); setCart([]); setCustomerId(null); setReceipt(inv); }
        }} />}
      <CloseShift open={closeOpen} onClose={() => setCloseOpen(false)} />
      {receipt && <Receipt inv={receipt} onClose={() => { setReceipt(null); setTimeout(() => searchRef.current?.focus(), 50); }} />}
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between"><span className="text-slate-500">{k}</span><span className="tabular-nums">{v}</span></div>;

function CustomerPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (id: string | null) => void }) {
  const db = useDb();
  const [q, setQ] = useState('');
  const list = db.parties.filter((p) => p.kind === 'customer' && `${p.name} ${p.gstin ?? ''} ${p.phone}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title="Customer">
      <Input autoFocus placeholder="Name, GSTIN or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 max-h-80 space-y-1 overflow-y-auto">
        <button onClick={() => onPick(null)} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-50"><b>Walk-in customer</b><span className="block text-sm text-slate-500">B2C · pays at the counter</span></button>
        {list.map((c) => <button key={c.id} onClick={() => onPick(c.id)} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-50"><b>{c.name}</b><span className="block text-sm text-slate-500">{c.gstin ?? 'Unregistered'} · {c.city} · {c.phone}</span></button>)}
      </div>
    </Modal>
  );
}

function PayModal({ open, onClose, total, allowCredit, needsPin, onFinalize }: { open: boolean; onClose: () => void; total: string; allowCredit: boolean; needsPin: boolean; onFinalize: (p: { mode: PaymentMode; amount: string; ref?: string }[], pin?: string) => void }) {
  const [pays, setPays] = useState<{ mode: PaymentMode; amount: string; ref: string }[]>([]);
  const [tendered, setTendered] = useState('');
  const [pin, setPin] = useState('');
  useEffect(() => { if (open) { setPays([{ mode: 'Cash', amount: D(total).toFixed(0), ref: '' }]); setTendered(''); setPin(''); } }, [open, total]);
  const paid = sum(pays.map((p) => p.amount || 0));
  const remaining = D(total).minus(paid);
  const cash = pays.find((p) => p.mode === 'Cash');
  const change = cash && tendered ? D(tendered).minus(cash.amount || 0) : null;
  const setAmt = (i: number, patch: Partial<(typeof pays)[number]>) => setPays(pays.map((p, j) => j === i ? { ...p, ...patch } : p));

  return (
    <Modal open={open} onClose={onClose} title={`Payment · ${inr(total, { decimals: 0 })}`}
      footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button size="lg" disabled={!remaining.isZero() || (needsPin && pin.length < 4)} onClick={() => onFinalize(pays.map((p) => ({ mode: p.mode, amount: p.amount, ref: p.ref || undefined })), pin || undefined)}>Finalize bill</Button></>}>
      <div className="space-y-3">
        {pays.map((p, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2">
              <Select className="w-36" value={p.mode} onChange={(e) => setAmt(i, { mode: e.target.value as PaymentMode })} aria-label="Payment mode">
                {MODES.filter((m) => m.mode !== 'Credit' || allowCredit).map((m) => <option key={m.mode}>{m.mode}</option>)}
              </Select>
              <Input className="text-lg font-semibold" inputMode="decimal" value={p.amount} aria-label="Amount" onChange={(e) => setAmt(i, { amount: e.target.value.replace(/[^0-9.]/g, '') })} />
              {pays.length > 1 && <Button variant="ghost" aria-label="Remove payment" onClick={() => setPays(pays.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>}
            </div>
            {(p.mode === 'UPI' || p.mode === 'Card' || p.mode === 'Bank') && <Input className="mt-2" placeholder={`${p.mode} reference / UTR (required for UPI & card)`} value={p.ref} onChange={(e) => setAmt(i, { ref: e.target.value })} />}
            {p.mode === 'UPI' && <p className="mt-1.5 text-xs text-slate-500">Show the shop's static UPI QR to the customer. (UPI VPA not configured in demo mode — enter the reference manually.)</p>}
          </div>
        ))}
        {!remaining.isZero() && (
          <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>{remaining.gt(0) ? `Remaining ${inr(remaining)}` : `Over by ${inr(remaining.abs())}`}</span>
            {remaining.gt(0) && <Button size="sm" variant="secondary" onClick={() => setPays([...pays, { mode: 'UPI', amount: remaining.toFixed(2), ref: '' }])}>Split: add payment</Button>}
          </div>
        )}
        {cash && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cash tendered"><Input inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value.replace(/[^0-9.]/g, ''))} placeholder={cash.amount} /></Field>
            <div><span className="mb-1.5 block text-sm font-medium text-slate-700">Change to return</span><p className={cn('text-2xl font-bold tabular-nums', change && change.lt(0) ? 'text-red-600' : 'text-slate-900')}>{change ? inr(change) : '—'}</p></div>
          </div>
        )}
        {needsPin && <Field label="Manager PIN (discount override — logged)"><Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></Field>}
      </div>
    </Modal>
  );
}

function CloseShift({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDb();
  const act = useAction();
  const shift = E.openShiftFor(db, db.company.counter);
  const [counts, setCounts] = useState<Record<string, string>>({});
  if (!shift) return null;
  const counted = sum(DENOMS.map((d) => D(d).times(counts[d] || 0)));
  const expected = E.shiftCashExpected(db, shift);
  const inv = db.invoices.filter((i) => i.shiftId === shift.id);
  const byMode = (m: PaymentMode) => sum(inv.flatMap((i) => i.payments.filter((p) => p.mode === m).map((p) => p.amount)));
  return (
    <Modal open={open} onClose={onClose} title="Close shift — cash count" wide
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => { if (act((c) => E.closeShift(c, counted.toString()), counted.equals(expected) ? 'Shift closed — no variance' : 'Shift closed — variance sent for Manager sign-off')) { setCounts({}); onClose(); } }}>Close shift</Button></>}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="space-y-2">
          {DENOMS.map((d) => (
            <div key={d} className="flex items-center gap-3">
              <span className="w-16 text-right font-medium">₹{d} ×</span>
              <Input className="w-24" inputMode="numeric" value={counts[d] ?? ''} onChange={(e) => setCounts({ ...counts, [d]: e.target.value.replace(/\D/g, '') })} aria-label={`Count of ₹${d}`} />
              <span className="tabular-nums text-slate-600">{inr(D(d).times(counts[d] || 0), { decimals: 0 })}</span>
            </div>
          ))}
        </div>
        <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
          <Row k="Opened" v={fmtDateTime(shift.openedAt)} />
          <Row k="Bills" v={String(inv.length)} />
          <Row k="Opening cash" v={inr(shift.openingCash)} />
          {(['Cash', 'UPI', 'Card', 'Bank', 'Credit'] as PaymentMode[]).map((m) => <Row key={m} k={`${m} sales`} v={inr(byMode(m))} />)}
          <div className="border-t border-slate-200 pt-2" />
          <Row k="Expected cash in drawer" v={inr(expected)} />
          <Row k="Counted" v={inr(counted)} />
          <div className={cn('flex justify-between text-base font-semibold', counted.equals(expected) ? 'text-emerald-700' : 'text-amber-700')}><span>Variance</span><span>{inr(counted.minus(expected))}</span></div>
          {!counted.equals(expected) && <p className="text-amber-800">A variance needs a Manager's sign-off before it posts to Cash Short/Over.</p>}
        </div>
      </div>
    </Modal>
  );
}

function Receipt({ inv, onClose }: { inv: Invoice; onClose: () => void }) {
  const db = useDb();
  return (
    <Modal open onClose={onClose} title="Bill finalized" footer={<><Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print receipt</Button><Button size="lg" onClick={onClose}>New bill</Button></>}>
      <div className="mx-auto w-[300px] bg-surface font-mono text-[12px] leading-snug text-slate-900">
        <p className="text-center text-sm font-bold">{db.company.name}</p>
        <p className="text-center">{db.company.address}</p>
        <p className="text-center">{db.company.gstin ? `GSTIN ${db.company.gstin}` : 'Not registered under GST'}</p>
        <p className="mt-1 border-y border-dashed border-slate-400 py-1 text-center font-bold">{(inv.docType ?? 'Tax invoice').toUpperCase()}</p>
        <p>No: {inv.no}</p><p>Date: {fmtDateTime(inv.date)}</p><p>To: {inv.customerName}{inv.customerGstin ? ` (${inv.customerGstin})` : ''}</p>
        <div className="my-1 border-t border-dashed border-slate-400" />
        {inv.lines.map((l) => <div key={l.itemId}><p>{l.name}</p><p className="flex justify-between"><span>{l.qty} × {l.rate}{D(l.discountPct).gt(0) ? ` −${l.discountPct}%` : ''} @{l.gstRate}%</span><span>{l.total}</span></p></div>)}
        <div className="my-1 border-t border-dashed border-slate-400" />
        <p className="flex justify-between"><span>Taxable</span><span>{inv.taxable}</span></p>
        {inv.intraState ? <><p className="flex justify-between"><span>CGST</span><span>{inv.cgst}</span></p><p className="flex justify-between"><span>SGST</span><span>{inv.sgst}</span></p></> : <p className="flex justify-between"><span>IGST</span><span>{inv.igst}</span></p>}
        <p className="flex justify-between"><span>Round off</span><span>{inv.roundOff}</span></p>
        <p className="flex justify-between text-sm font-bold"><span>TOTAL</span><span>{inr(inv.grandTotal)}</span></p>
        {inv.payments.map((p, i) => <p key={i} className="flex justify-between"><span>{p.mode}{p.ref ? ` ${p.ref}` : ''}</span><span>{p.amount}</span></p>)}
        <p className="mt-2 text-center">Thank you! Visit again.</p>
      </div>
      {inv.messages.length > 0 && <p className="mt-3 text-center text-xs text-amber-700">WhatsApp/email to customer queued (mock — no provider connected).</p>}
    </Modal>
  );
}
