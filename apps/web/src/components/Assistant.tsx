import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Mic, MicOff, Send, Sparkles, X } from 'lucide-react';
import { D, sum } from '@erp/gst-rules';
import { useAction, useCan, useDb, useStore, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import type { DB, Item, Party } from '@/domain/types';
import { cn, fmtDate, inr, inrCompact, istDayKey, qty } from '@/lib/format';
import { Button, Input, StatusChip } from './ui';

// ─────────────────────────── rule-based intent parsing (no LLM connected)

interface POCardData { kind: 'po'; vendorId: string; itemId: string; qty: string; rate: string; expectedDate: string; done?: string }
interface PRCardData { kind: 'pr'; lines: { itemId: string; qty: string }[]; done?: string }
interface Msg { role: 'user' | 'ai'; text: ReactNode; how?: string[]; card?: POCardData | PRCardData; chips?: { label: string; send: string }[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ').trim();
const UOM_WORDS: Record<string, string> = { kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', pcs: 'pcs', pieces: 'pcs', piece: 'pcs', nos: 'pcs', ltr: 'ltr', litre: 'ltr', litres: 'ltr', liter: 'ltr', liters: 'ltr' };

function matchItems(db: DB, text: string): Item[] {
  const t = ` ${norm(text)} `;
  const scored = db.items.map((it) => {
    let s = 0;
    const name = norm(it.name);
    if (t.includes(` ${name} `)) s += 10;
    if (t.includes(` ${norm(it.code)} `)) s += 10;
    for (const a of it.aliases) if (t.includes(` ${a} `)) s += a.includes(' ') ? 6 : 2;
    for (const w of name.split(' ')) if (w.length > 2 && t.includes(` ${w} `)) s += 1;
    return { it, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) return [];
  const top = scored[0].s;
  return scored.filter((x) => x.s === top).map((x) => x.it);
}

function matchVendor(db: DB, text: string): Party | undefined {
  const t = norm(text);
  return db.parties.filter((p) => p.kind === 'vendor').find((p) => {
    const words = norm(p.name).split(' ').filter((w) => !['pvt', 'ltd', 'and', 'co', 'works'].includes(w) && w.length > 2);
    return words.length > 0 && words.slice(0, 2).every((w) => t.includes(w));
  });
}

function parseQty(text: string): { qty?: string; uom?: string } {
  const m = norm(text).match(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|kilograms?|pcs|pieces?|nos|ltr|litres?|liters?)?/);
  return m ? { qty: m[1], uom: m[2] ? UOM_WORDS[m[2]] : undefined } : {};
}

function periodRange(text: string): { label: string; from: Date; prevFrom: Date; prevTo: Date } {
  const now = new Date();
  const startToday = new Date(`${istDayKey(now)}T00:00:00+05:30`);
  const t = norm(text);
  if (/today|aaj/.test(t)) return { label: 'today', from: startToday, prevFrom: new Date(startToday.getTime() - 86400000), prevTo: startToday };
  if (/month|mahina|mahine/.test(t)) { const f = new Date(now.getTime() - 30 * 86400000); return { label: 'the last 30 days', from: f, prevFrom: new Date(f.getTime() - 30 * 86400000), prevTo: f }; }
  const f = new Date(now.getTime() - 7 * 86400000);
  return { label: 'the last 7 days', from: f, prevFrom: new Date(f.getTime() - 7 * 86400000), prevTo: f };
}

function respond(db: DB, input: string, perms: (p: Parameters<ReturnType<typeof useCan>>[0]) => boolean): Msg {
  const t = norm(input);

  // Create PO / buy intent
  if (/\b(purchase order|po|order|buy|mangao|mangwa|mangwao|kharid|chahiye|raise)\b/.test(t) && !/\b(sales order|status|list|show|overdue|pending)\b/.test(t)) {
    if (!perms('po.create')) return { role: 'ai', text: 'Your role cannot create purchase orders, so I can’t draft one for you.', how: ['Checked your role permissions (po.create).'] };
    const items = matchItems(db, t);
    const { qty: q } = parseQty(t);
    if (!items.length) return { role: 'ai', text: 'Which item should I order? I couldn’t match an item name.', chips: db.items.filter((i) => i.type !== 'FG').slice(0, 5).map((i) => ({ label: i.name, send: `${input} ${i.name}` })) };
    if (items.length > 1) {
      return { role: 'ai', text: `Which one did you mean?`, how: [`"${input}" matched ${items.length} items equally.`],
        chips: items.map((i) => ({ label: `${i.name} (${qty(E.stockQty(db, i.id), i.uom)} in stock)`, send: `${input.replace(/steel|ss|sheet|rod/gi, '')} ${i.code}` })) };
    }
    const item = items[0];
    if (!q) return { role: 'ai', text: `How much ${item.name} (${item.uom})?`, chips: ['100', '250', '500'].map((n) => ({ label: `${n} ${item.uom}`, send: `${input} ${n} ${item.uom}` })) };
    let vendor = matchVendor(db, t);
    const how = [`Item matched: ${item.name} (${item.code}).`];
    if (!vendor) {
      const last = [...db.pos].reverse().find((p) => p.lines.some((l) => l.itemId === item.id));
      vendor = last ? E.findParty(db, last.vendorId) : undefined;
      if (vendor) how.push(`No supplier named — used the last supplier for this item (${last!.no}).`);
    } else how.push(`Supplier matched: ${vendor.name}.`);
    if (!vendor) return { role: 'ai', text: `Which supplier should I use for ${item.name}?`, chips: db.parties.filter((p) => p.kind === 'vendor').map((v) => ({ label: v.name, send: `${input} from ${v.name}` })) };
    const rate = E.defaultRate(db, vendor.id, item.id);
    how.push(`Rate ₹${rate} = last PO rate from this supplier, else standard cost.`);
    const lead = vendor.leadTimeDays ?? 5;
    const exp = new Date(Date.now() + lead * 86400000).toISOString().slice(0, 10);
    how.push(`Delivery date = today + supplier lead time (${lead} days).`);
    return { role: 'ai', text: 'Here is a draft. Check the values — nothing is created until you press Confirm.', how, card: { kind: 'po', vendorId: vendor.id, itemId: item.id, qty: q, rate, expectedDate: exp } };
  }

  // Stock lookup
  if (/\b(stock|kitna|kitni|available|how much|on hand)\b/.test(t) && !/low/.test(t)) {
    const items = matchItems(db, t);
    if (!items.length) return { role: 'ai', text: 'Which item? Try “stock of MS sheet”.', chips: db.items.slice(0, 4).map((i) => ({ label: i.name, send: `stock of ${i.code}` })) };
    return { role: 'ai', text: <div className="space-y-2">{items.map((i) => (
      <div key={i.id} className="rounded-lg border border-slate-200 p-2.5">
        <p className="font-medium">{i.name}</p>
        <p className="text-sm text-slate-600">On hand {qty(E.stockQty(db, i.id), i.uom)} · QC hold {qty(E.stockQty(db, i.id, 'QC'), i.uom)} · Reserved {qty(E.reservedQty(db, i.id), i.uom)} · <b>Available {qty(E.availableQty(db, i.id), i.uom)}</b></p>
      </div>))}</div>,
      how: ['Summed the append-only stock ledger by location (MAIN, QC hold).', 'Reserved = open confirmed sales orders. Available = on hand − reserved.'] };
  }

  // Low stock
  if (/\b(low|reorder|kam|short|shortage)\b/.test(t)) {
    const low = E.lowStockItems(db);
    if (!low.length) return { role: 'ai', text: 'Nothing is at or below its reorder level right now.', how: ['Compared available qty with each item’s reorder level.'] };
    const lines = low.map((i) => ({ itemId: i.id, qty: D(i.reorderLevel).times(2).minus(E.availableQty(db, i.id)).ceil().toString() }));
    return { role: 'ai', text: <div><p className="mb-2">{low.length} item(s) are at or below reorder level:</p><ul className="list-disc space-y-0.5 pl-5 text-sm">{low.map((i) => <li key={i.id}>{i.name}: {qty(E.availableQty(db, i.id), i.uom)} available (reorder at {qty(i.reorderLevel, i.uom)})</li>)}</ul></div>,
      how: ['Available qty vs reorder level from the item master.', 'Suggested qty tops each item up to 2 × reorder level.'], card: perms('pr.create') ? { kind: 'pr', lines } : undefined };
  }

  // Sales figures
  if (/\b(sales|sale|revenue|bikri|turnover)\b/.test(t)) {
    if (!perms('invoice.view')) return { role: 'ai', text: 'Your role can’t view sales figures.' };
    const p = periodRange(t);
    const inRange = (from: Date, to: Date) => db.invoices.filter((i) => new Date(i.date) >= from && new Date(i.date) < to);
    const cur = inRange(p.from, new Date(Date.now() + 1000));
    const prev = inRange(p.prevFrom, p.prevTo);
    const curV = sum(cur.map((i) => i.grandTotal)), prevV = sum(prev.map((i) => i.grandTotal));
    const ch = prevV.gt(0) ? curV.minus(prevV).dividedBy(prevV).times(100).toDecimalPlaces(1) : null;
    const byCust = new Map<string, ReturnType<typeof D>>();
    for (const i of cur) byCust.set(i.customerName, (byCust.get(i.customerName) ?? D(0)).plus(i.grandTotal));
    const top = [...byCust.entries()].sort((a, b) => b[1].comparedTo(a[1]))[0];
    return { role: 'ai', text: <p>Sales in {p.label}: <b>{inrCompact(curV)}</b> across {cur.length} invoices{ch !== null && <> — {ch.gte(0) ? 'up' : 'down'} {ch.abs().toString()}% vs the previous period ({inrCompact(prevV)})</>}.{top && <> Largest customer: {top[0]} ({inrCompact(top[1])}).</>}</p>,
      how: [`Summed grand totals of ${cur.length} finalized invoices dated in ${p.label}.`, `Previous period: ${prev.length} invoices.`] };
  }

  // Approvals / overdue
  if (/\b(approv|pending|waiting)\b/.test(t)) {
    const n = db.pos.filter((p) => p.status === 'Pending approval').length + db.prs.filter((p) => p.status === 'Submitted').length + db.sos.filter((s) => s.status === 'Pending approval').length;
    return { role: 'ai', text: `${n} document(s) are waiting for approval across POs, requisitions and sales orders.`, how: ['Counted documents in Pending approval / Submitted states.'], chips: [{ label: 'Open approval inbox', send: '__nav:/app/approvals' }] };
  }
  if (/\b(overdue|late|delay)\b/.test(t)) {
    const today = new Date().toISOString().slice(0, 10);
    const od = db.pos.filter((p) => E.isReceivable(p) && p.expectedDate < today);
    const ar = db.invoices.filter((i) => D(i.paid).lt(i.grandTotal) && (Date.now() - new Date(i.date).getTime()) / 86400000 > (E.findParty(db, i.customerId)?.creditDays ?? 0));
    return { role: 'ai', text: <div className="text-sm"><p><b>{od.length}</b> purchase order(s) past their delivery date{od.length ? `: ${od.map((p) => p.no).join(', ')}` : ''}.</p><p className="mt-1"><b>{ar.length}</b> invoice(s) past customer credit days{ar.length ? `: ${ar.map((i) => i.no).join(', ')}` : ''}.</p></div>,
      how: ['POs: expected date earlier than today and not fully received.', 'Invoices: unpaid balance and age above the customer’s credit days.'] };
  }
  if (/\b(receivable|outstanding|due|collect|baaki)\b/.test(t)) {
    if (!perms('accounts.view')) return { role: 'ai', text: 'Your role can’t view receivables.' };
    const open = db.invoices.filter((i) => D(i.paid).lt(i.grandTotal));
    const tot = sum(open.map((i) => D(i.grandTotal).minus(i.paid)));
    return { role: 'ai', text: `Total receivable: ${inr(tot)} across ${open.length} invoice(s).`, how: ['Grand total minus amounts received, for every finalized invoice.'], chips: [{ label: 'Open receivables', send: '__nav:/app/money/receivables' }] };
  }

  return { role: 'ai', text: 'I can draft purchase orders, check stock, list low-stock items, summarise sales and show what is pending or overdue. Try one of these:', chips: SUGGESTIONS.map((s) => ({ label: s, send: s })) };
}

const SUGGESTIONS = ['Create a PO for 500 kg steel from ABC Metals', 'Stock of MS sheet', 'What is low on stock?', 'Sales this week', 'What is overdue?'];

// ─────────────────────────── voice (browser Web Speech API — quick fallback adapter)

type SR = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const SpeechCtor = (): (new () => SR) | undefined => (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;

// ─────────────────────────── panel

export function Assistant() {
  const open = useStore((s) => s.assistantOpen);
  const setOpen = useStore((s) => s.setAssistant);
  const db = useDb();
  const user = useUser();
  const can = useCan();
  const loc = useLocation();
  const navigate = useNavigate();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [lang, setLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const recRef = useRef<SR | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  // Block body: newer browsers return a Promise from scrollIntoView, and an effect must not return one.
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  const context = useMemo(() => {
    const m = loc.pathname.match(/\/app\/buy\/orders\/(.+)/);
    if (m) return `On: ${db.pos.find((p) => p.id === m[1])?.no ?? 'PO'}`;
    const seg = loc.pathname.split('/').filter(Boolean);
    return `On: ${seg.slice(1).join(' / ') || (seg[0] === 'app' ? 'Dashboard' : seg[0] ?? 'Home')}`;
  }, [loc.pathname, db.pos]);

  const send = (raw: string) => {
    const s = raw.trim();
    if (!s) return;
    if (s.startsWith('__nav:')) { navigate(s.slice(6)); return; }
    setMsgs((m) => [...m, { role: 'user', text: s }, respond(db, s, can)]);
    setText('');
  };

  const toggleMic = () => {
    const Ctor = SpeechCtor();
    if (!Ctor) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (e) => setText(Array.from(e.results).map((r) => r[0].transcript).join(' '));
    rec.onend = () => setListening(false);
    rec.onerror = (e) => { setListening(false); setMsgs((m) => [...m, { role: 'ai', text: `Voice input stopped: ${e.error}. You can type instead.` }]); };
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  if (!open) return null;
  const voiceOk = !!SpeechCtor();

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[420px] flex-col border-l border-slate-200 bg-surface shadow-2xl xl:shadow-none" aria-label="AI assistant">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <Sparkles className="h-5 w-5 text-brand-700" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">Assistant</p>
          <p className="truncate text-xs text-slate-500">Rule-based · no LLM connected · acts as {user.name}</p>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{context}</span>
        <button onClick={() => setOpen(false)} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close assistant"><X className="h-5 w-5" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {msgs.length === 0 && (
          <div>
            <p className="text-sm text-slate-600">Ask in English or Hinglish. I prepare drafts only. You confirm every action, and it runs with your permissions.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:border-brand-300 hover:bg-brand-50">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn('flex', m.role === 'user' && 'justify-end')}>
            <div className={cn('max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[15px]', m.role === 'user' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-800')}>
              <div>{m.text}</div>
              {m.card?.kind === 'po' && <POCard data={m.card} onDone={(no) => setMsgs((all) => all.map((x, j) => j === i && x.card ? { ...x, card: { ...x.card, done: no } } : x))} />}
              {m.card?.kind === 'pr' && <PRCard data={m.card} onDone={(no) => setMsgs((all) => all.map((x, j) => j === i && x.card ? { ...x, card: { ...x.card, done: no } } : x))} />}
              {m.chips && <div className="mt-2 flex flex-wrap gap-1.5">{m.chips.map((c) => <button key={c.label} onClick={() => send(c.send)} className="rounded-full border border-slate-300 bg-surface px-2.5 py-1 text-sm hover:border-brand-400">{c.label}</button>)}</div>}
              {m.how && <How lines={m.how} />}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="border-t border-slate-100 p-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggleMic} disabled={!voiceOk} title={voiceOk ? 'Push to talk' : 'Voice input is not supported in this browser (try Chrome or Edge)'}
            className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full border', listening ? 'animate-pulse border-red-300 bg-red-50 text-red-600' : 'border-slate-300 text-slate-600 hover:bg-slate-50', !voiceOk && 'opacity-40')}
            aria-label={listening ? 'Stop listening' : 'Start voice input'}>
            {voiceOk ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
          </button>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? 'Listening…' : 'Ask or tell me what to do…'} aria-label="Message" />
          <Button type="submit" size="md" className="w-10 px-0" aria-label="Send"><Send className="h-4 w-4" /></Button>
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
          <select value={lang} onChange={(e) => setLang(e.target.value)} className="bg-transparent" aria-label="Voice language">
            <option value="en-IN">English (India)</option><option value="hi-IN">हिन्दी / Hinglish</option><option value="mr-IN">मराठी</option>
          </select>
          <span>Ctrl+J to toggle</span>
        </div>
      </form>
    </aside>
  );
}

function How({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 border-t border-slate-200 pt-1.5">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700">
        How I got this <ChevronDown className={cn('h-3.5 w-3.5 transition', open && 'rotate-180')} />
      </button>
      {open && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}

function POCard({ data, onDone }: { data: POCardData; onDone: (no: string) => void }) {
  const db = useDb();
  const act = useAction();
  const navigate = useNavigate();
  const [q, setQ] = useState(data.qty);
  const [rate, setRate] = useState(data.rate);
  const [exp, setExp] = useState(data.expectedDate);
  const item = E.findItem(db, data.itemId)!;
  const vendor = E.findParty(db, data.vendorId)!;
  const pv = E.poPreview(db, vendor.id, [{ itemId: item.id, qty: q || '0', rate: rate || '0' }], new Date());
  const avg = E.rate90dAvg(db, item.id, new Date());
  if (data.done) return <div className="mt-2 rounded-xl border border-emerald-200 bg-surface p-3 text-sm"><StatusChip status="Approved" tone="green" className="mr-1" /> Created <button className="font-medium text-brand-700 underline" onClick={() => navigate(`/app/buy/orders/${db.pos.find((p) => p.no === data.done)?.id}`)}>{data.done}</button></div>;
  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-surface p-3 text-sm text-slate-800">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Draft purchase order</p>
      <p className="mt-1 font-medium">{vendor.name}</p>
      <p className="text-xs text-slate-500">GSTIN {vendor.gstin} · {pv.intraState ? 'CGST + SGST (same state)' : 'IGST (inter-state)'}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <label className="col-span-3 text-xs text-slate-500">{item.name}</label>
        <label className="text-xs">Qty ({item.uom})<Input className="mt-0.5 h-9" value={q} onChange={(e) => setQ(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" /></label>
        <label className="text-xs">Rate ₹<Input className="mt-0.5 h-9" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" /></label>
        <label className="text-xs">Deliver by<Input type="date" className="mt-0.5 h-9 px-1.5" value={exp} onChange={(e) => setExp(e.target.value)} /></label>
      </div>
      <div className="mt-2 space-y-0.5 rounded-lg bg-slate-50 p-2 text-xs">
        <div className="flex justify-between"><span>Taxable</span><span>{inr(pv.totals.taxable)}</span></div>
        <div className="flex justify-between"><span>GST {item.gstRate}%</span><span>{inr(pv.totals.tax)}</span></div>
        <div className="flex justify-between font-semibold text-sm"><span>Total</span><span>{inr(pv.totals.grandTotal)}</span></div>
      </div>
      <p className="mt-2 text-xs">{pv.needsApproval ? <StatusChip status={`Needs Manager approval (above ${inr(db.settings.poApprovalLimit, { decimals: 0 })})`} tone="amber" /> : <StatusChip status="Auto-approves (within limit)" tone="green" />}</p>
      {avg && <p className={cn('mt-1 text-xs', pv.flags.length ? 'text-amber-700' : 'text-emerald-700')}>{pv.flags.length ? `⚠ ${pv.flags[0]}` : `Rate is within ${db.settings.rateAnomalyPct}% of the 90-day average ₹${avg} ✓`}</p>}
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => { const po = act((c) => E.createPO(c, { vendorId: vendor.id, lines: [{ itemId: item.id, qty: q, rate }], expectedDate: exp }), (p) => `${p.no} created — ${p.status}`); if (po) onDone(po.no); }}>Confirm & create</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate(`/app/buy/orders/new?vendor=${vendor.id}&item=${item.id}&qty=${q}&rate=${rate}`)}>Edit in form</Button>
      </div>
    </div>
  );
}

function PRCard({ data, onDone }: { data: PRCardData; onDone: (no: string) => void }) {
  const db = useDb();
  const act = useAction();
  if (data.done) return <p className="mt-2 text-sm text-emerald-700">✓ Created {data.done}</p>;
  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-surface p-3 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Draft purchase requisition</p>
      <ul className="mt-1 text-sm">{data.lines.map((l) => <li key={l.itemId}>{qty(l.qty, E.findItem(db, l.itemId)?.uom)} {E.findItem(db, l.itemId)?.name}</li>)}</ul>
      <div className="mt-2 flex gap-2">
        <Button size="sm" onClick={() => { const pr = act((c) => E.createPR(c, { lines: data.lines, reason: 'Low stock (assistant suggestion)' }), (p) => `${p.no} created — ${p.status}`); if (pr) onDone(pr.no); }}>Confirm & create</Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">Requested {fmtDate(new Date())}</p>
    </div>
  );
}
