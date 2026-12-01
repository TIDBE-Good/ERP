import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Coffee, Delete, LogOut, Mic, Package, Pause, Play, RefreshCw, Wrench, X } from 'lucide-react';
import { D } from '@erp/gst-rules';
import { useAction, useDb, useStore, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import { can } from '@/lib/rbac';
import { Button, ThemeToggle } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { cn, qty } from '@/lib/format';

const PAUSE_REASONS = [
  { label: 'Machine breakdown', icon: Wrench }, { label: 'No material', icon: Package },
  { label: 'Tea break', icon: Coffee }, { label: 'Changeover', icon: RefreshCw },
];
const REJECT_REASONS = ['Crack', 'Dimension out', 'Burr', 'Paint defect', 'Bend wrong'];

type Panel = null | 'good' | 'reject' | 'pause' | 'material' | 'complete';

export default function Floor() {
  useTitle('Shop floor');
  const db = useDb();
  const user = useUser();
  const switchUser = useStore((s) => s.switchUser);
  const act = useAction();
  const [signedIn, setSignedIn] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [num, setNum] = useState('');
  const [reason, setReason] = useState('');
  const [matItem, setMatItem] = useState('');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t); }, []);

  const operators = db.users.filter((u) => u.active && can(u.role, 'floor.report'));
  const jobs = db.wos.filter((w) => ['Released', 'In progress'].includes(w.status));
  const job = db.wos.find((w) => w.id === jobId);
  const it = job ? E.findItem(db, job.itemId) : undefined;

  if (!signedIn) {
    return (
      <div className="flex min-h-screen flex-col bg-ink-900 p-6 text-white">
        <div className="flex items-center justify-between"><Link to="/app" className="flex items-center gap-2 text-ink-300"><ArrowLeft className="h-5 w-5" /> Exit kiosk</Link><span className="flex items-center gap-2 text-ink-400">{db.company.plant} · Shop floor <ThemeToggle onDark /></span></div>
        <div className="mx-auto mt-10 w-full max-w-2xl">
          <h1 className="text-center text-4xl font-semibold">Who is working?</h1>
          {!pick ? (
            <div className="mt-8 grid grid-cols-2 gap-4">
              {operators.length === 0 && <p className="col-span-2 text-center text-ink-400">No shop-floor users yet. Create Manager-role logins in Settings → Users.</p>}
              {operators.map((o) => (
                <button key={o.id} onClick={() => { setPick(o.id); setPin(''); setPinErr(''); }} className="flex min-h-[96px] items-center gap-4 rounded-2xl bg-ink-800 p-5 text-left hover:bg-ink-700">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-xl font-semibold">{o.name.split(' ').map((p) => p[0]).join('')}</span>
                  <span><span className="block text-xl font-semibold">{o.name}</span><span className="text-sm text-ink-400">{o.title}</span></span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mx-auto mt-8 max-w-sm text-center">
              <p className="text-xl">{db.users.find((u) => u.id === pick)?.name} — enter your PIN</p>
              <p className="mt-1 text-sm text-ink-400">Your 4-digit PIN was set when your login was created</p>
              <div className="my-5 flex justify-center gap-3">{[0, 1, 2, 3].map((i) => <span key={i} className={cn('h-5 w-5 rounded-full', i < pin.length ? 'bg-surface' : 'bg-ink-700')} />)}</div>
              {pinErr && <p className="mb-3 text-red-400">{pinErr}</p>}
              <Keypad dark value={pin} onChange={(v) => {
                setPin(v.slice(0, 4));
                if (v.length === 4) {
                  const u = db.users.find((x) => x.id === pick);
                  if (u?.pin === v) { switchUser(u.id); setSignedIn(true); } else { setPinErr('Wrong PIN, try again'); setPin(''); }
                }
              }} />
              <button onClick={() => setPick(null)} className="mt-4 text-ink-400 underline">Choose someone else</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const openPanel = (p: Panel) => { setPanel(p); setNum(''); setReason(''); setMatItem(''); };
  const listen = () => {
    const Ctor = (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = 'en-IN';
    r.onresult = (e) => { const m = e.results[0][0].transcript.match(/\d+/); if (m) setNum(m[0]); };
    r.start();
  };

  return (
    <div className="min-h-screen bg-slate-100 text-[18px]">
      <header className="flex h-20 items-center gap-4 bg-ink-900 px-6 text-white">
        {job ? <button onClick={() => { setJobId(null); setPanel(null); }} className="flex items-center gap-2 text-lg"><ArrowLeft className="h-6 w-6" /> My jobs</button> : <span className="text-xl font-semibold">My jobs</span>}
        <span className="ml-auto text-ink-300">{user.name}</span>
        <ThemeToggle onDark />
        <button onClick={() => { setSignedIn(false); setPick(null); setJobId(null); }} className="flex items-center gap-2 rounded-lg bg-ink-800 px-4 py-2"><LogOut className="h-5 w-5" /> Sign out</button>
      </header>

      {!job && (
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 p-6 md:grid-cols-2">
          {jobs.length === 0 && <p className="col-span-2 py-16 text-center text-xl text-slate-500">No released jobs. Ask your supervisor to release a work order.</p>}
          {jobs.map((w) => {
            const i = E.findItem(db, w.itemId)!;
            const pct = Math.min(100, Number(D(w.goodQty).dividedBy(w.qty).times(100).toFixed(0)));
            return (
              <button key={w.id} onClick={() => setJobId(w.id)} className="rounded-2xl bg-surface p-6 text-left shadow-sm ring-1 ring-slate-200 hover:ring-brand-400">
                <div className="flex items-center justify-between"><span className="text-2xl font-bold text-slate-900">{w.no}</span>
                  <span className={cn('rounded-full px-3 py-1 text-sm font-semibold', w.running ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700')}>{w.running ? '▶ Running' : w.status === 'Released' ? 'Not started' : '❚❚ Paused'}</span></div>
                <p className="mt-2 text-xl text-slate-800">{i.name}</p>
                <div className="mt-4 h-3 rounded-full bg-slate-100"><div className="h-3 rounded-full bg-brand-600" style={{ width: `${pct}%` }} /></div>
                <p className="mt-2 text-slate-600"><b className="text-3xl text-slate-900">{qty(w.goodQty)}</b> / {qty(w.qty, i.uom)} done</p>
              </button>
            );
          })}
        </div>
      )}

      {job && it && (
        <div className="mx-auto max-w-5xl p-6">
          <div className="rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div><p className="text-3xl font-bold text-slate-900">{job.no}</p><p className="text-xl text-slate-600">{it.name}</p></div>
              <div className="text-right"><p className="text-5xl font-bold tabular-nums text-slate-900">{qty(job.goodQty)}<span className="text-2xl text-slate-500"> / {qty(job.qty)}</span></p><p className="text-slate-500">good · {qty(job.rejectQty)} rejected</p></div>
            </div>
            <p className="mt-3 text-slate-600">Material: Issued ✓ · {job.running && job.runStartedAt ? `Running for ${Math.round((Date.now() - new Date(job.runStartedAt).getTime()) / 60000)} min` : job.status === 'Released' ? 'Not started' : 'Paused'}</p>
          </div>

          {!panel && (
            <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
              {!job.running
                ? <Big color="bg-emerald-600" icon={Play} label="START JOB" onClick={() => act((c) => E.startWO(c, job.id), 'Job started')} />
                : <Big color="bg-amber-500" icon={Pause} label="PAUSE" onClick={() => openPanel('pause')} />}
              <Big color="bg-brand-700" icon={Check} label="REPORT PRODUCTION" disabled={job.status !== 'In progress'} onClick={() => openPanel('good')} />
              <Big color="bg-red-600" icon={X} label="REPORT REJECTION" disabled={job.status !== 'In progress'} onClick={() => openPanel('reject')} />
              <Big color="bg-ink-700" icon={Package} label="MATERIAL NEEDED" onClick={() => openPanel('material')} />
              <Big color="bg-ink-900" icon={Check} label="COMPLETE JOB" disabled={job.status !== 'In progress' || !D(job.goodQty).gt(0)} onClick={() => openPanel('complete')} />
            </div>
          )}

          {(panel === 'good' || panel === 'reject') && (
            <div className="mt-6 rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-slate-200">
              <p className="text-2xl font-semibold">{panel === 'good' ? 'How many good pieces?' : 'How many rejected?'}</p>
              <div className="my-4 flex items-center gap-4">
                <div className="flex h-24 min-w-[200px] items-center justify-center rounded-xl bg-slate-100 px-6 text-6xl font-bold tabular-nums">{num || '0'}</div>
                <Button size="xl" variant="secondary" icon={<Mic className="h-7 w-7" />} onClick={listen} aria-label="Speak the number">Speak</Button>
              </div>
              {panel === 'reject' && (
                <div className="mb-4 flex flex-wrap gap-2">{REJECT_REASONS.map((r) => <button key={r} onClick={() => setReason(r)} className={cn('min-h-[56px] rounded-xl border-2 px-5 text-lg', reason === r ? 'border-red-600 bg-red-50 text-red-800' : 'border-slate-200')}>{r}</button>)}</div>
              )}
              <Keypad value={num} onChange={setNum} />
              <div className="mt-5 flex gap-3">
                <Button size="xl" variant="secondary" onClick={() => setPanel(null)}>Cancel</Button>
                <Button size="xl" className="flex-1" variant={panel === 'good' ? 'primary' : 'danger'} disabled={!num} onClick={() => {
                  const ok = act((c) => E.reportProduction(c, job.id, panel === 'good' ? { good: num } : { rejected: num, reason }), `${num} ${panel === 'good' ? 'good' : 'rejected'} recorded ✓`);
                  if (ok !== undefined) setPanel(null);
                }}>✓ Save {num || ''}</Button>
              </div>
            </div>
          )}

          {panel === 'pause' && (
            <div className="mt-6 rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-slate-200">
              <p className="mb-4 text-2xl font-semibold">Why are you pausing?</p>
              <div className="grid grid-cols-2 gap-4">
                {PAUSE_REASONS.map((r) => <button key={r.label} onClick={() => { if (act((c) => E.pauseWO(c, job.id, r.label), `Paused: ${r.label}`) !== undefined) setPanel(null); }}
                  className="flex min-h-[96px] items-center gap-4 rounded-2xl border-2 border-slate-200 p-5 text-xl hover:border-amber-500"><r.icon className="h-10 w-10 text-amber-600" />{r.label}</button>)}
              </div>
              <Button size="xl" variant="secondary" className="mt-4" onClick={() => setPanel(null)}>Cancel</Button>
            </div>
          )}

          {panel === 'material' && (
            <div className="mt-6 rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-slate-200">
              <p className="mb-4 text-2xl font-semibold">Which material do you need?</p>
              <div className="grid grid-cols-2 gap-3">
                {(db.boms.find((b) => b.itemId === job.itemId)?.lines ?? []).map((l) => <button key={l.itemId} onClick={() => setMatItem(l.itemId)} className={cn('min-h-[64px] rounded-xl border-2 p-4 text-left text-lg', matItem === l.itemId ? 'border-brand-600 bg-brand-50' : 'border-slate-200')}>{E.findItem(db, l.itemId)?.name}<span className="block text-sm text-slate-500">{qty(E.availableQty(db, l.itemId), E.findItem(db, l.itemId)?.uom)} in store</span></button>)}
              </div>
              {matItem && <><p className="mt-4 text-lg">How much ({E.findItem(db, matItem)?.uom})? <b className="text-3xl">{num || '0'}</b></p><Keypad value={num} onChange={setNum} /></>}
              <div className="mt-5 flex gap-3">
                <Button size="xl" variant="secondary" onClick={() => setPanel(null)}>Cancel</Button>
                <Button size="xl" className="flex-1" disabled={!matItem || !num} onClick={() => { if (act((c) => E.createPR(c, { lines: [{ itemId: matItem, qty: num }], reason: `Material needed on ${job.no}` }), (p) => `Request ${p.no} sent to store`)) setPanel(null); }}>Send request</Button>
              </div>
            </div>
          )}

          {panel === 'complete' && (
            <div className="mt-6 rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-slate-200">
              <p className="text-2xl font-semibold">Complete {job.no}?</p>
              <p className="mt-2 text-xl text-slate-700">{qty(job.goodQty)} good, {qty(job.rejectQty)} rejected, run time {Math.floor(job.runMinutes / 60)} h {job.runMinutes % 60} m{job.running ? ' + current run' : ''}, {job.downtime.length} pause(s).</p>
              <p className="mt-1 text-slate-500">Good pieces go into finished-goods stock.</p>
              <div className="mt-5 flex gap-3">
                <Button size="xl" variant="secondary" onClick={() => setPanel(null)}>Not yet</Button>
                <Button size="xl" variant="success" className="flex-1" onClick={() => { if (act((c) => E.completeWO(c, job.id), 'Job completed ✓') !== undefined) { setPanel(null); setJobId(null); } }}>✓ Complete job</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Big({ label, icon: Icon, color, onClick, disabled }: { label: string; icon: typeof Play; color: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={cn('flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-2xl text-xl font-bold text-white shadow-sm disabled:opacity-35', color)}>
      <Icon className="h-10 w-10" />{label}
    </button>
  );
}

function Keypad({ value, onChange, dark }: { value: string; onChange: (v: string) => void; dark?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];
  return (
    <div className="mx-auto grid max-w-sm grid-cols-3 gap-3">
      {keys.map((k) => (
        <button key={k} type="button" aria-label={k === '⌫' ? 'Delete' : k === 'C' ? 'Clear' : k}
          onClick={() => onChange(k === 'C' ? '' : k === '⌫' ? value.slice(0, -1) : (value + k).replace(/^0+(?=\d)/, ''))}
          className={cn('flex h-16 items-center justify-center rounded-xl text-2xl font-semibold', dark ? 'bg-ink-800 hover:bg-ink-700' : 'bg-slate-100 hover:bg-slate-200')}>
          {k === '⌫' ? <Delete className="h-6 w-6" /> : k}
        </button>
      ))}
    </div>
  );
}
