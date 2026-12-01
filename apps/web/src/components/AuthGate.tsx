import { useState, type ReactNode } from 'react';
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react';
import { useDb, useSessionUser, useStore } from '@/store/store';
import { SAMPLE_PASSWORD } from '@/domain/seed';
import { Button, Field, Input, Notice, ThemeToggle } from './ui';

/** Nothing renders until someone is signed in. With no users at all, the first Super Admin is created here. */
export function AuthGate({ children }: { children: ReactNode }) {
  const db = useDb();
  const user = useSessionUser();
  if (db.users.length === 0) return <Shell><CreateSuperAdmin /></Shell>;
  if (!user) return <Shell><SignIn /></Shell>;
  return <>{children}</>;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 to-brand-50 p-4">
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-700 text-lg font-bold text-white">E</div>
          <span className="text-xl font-semibold text-slate-900">Ai powered ERP</span>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-surface p-7 shadow-sm">{children}</div>
        <p className="mt-4 text-center text-xs text-slate-500">Local mode: accounts and data are stored only in this browser.</p>
      </div>
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete, id }: { value: string; onChange: (v: string) => void; autoComplete: string; id?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className="pr-10" />
      <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100" aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function CreateSuperAdmin() {
  const createSuperAdmin = useStore((s) => s.createSuperAdmin);
  const [f, setF] = useState({ name: '', username: '', password: '', confirm: '', pin: '' });
  const [err, setErr] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (f.password !== f.confirm) { setErr('The two passwords do not match.'); return; }
    try { createSuperAdmin({ name: f.name, username: f.username, password: f.password, pin: f.pin }); }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
  };
  return (
    <form onSubmit={submit}>
      <div className="mb-1 flex items-center gap-2 text-brand-700"><ShieldCheck className="h-5 w-5" /><span className="text-sm font-semibold uppercase tracking-wide">First-time setup</span></div>
      <h1 className="text-2xl font-semibold text-slate-900">Create the Super Admin</h1>
      <p className="mt-1 text-sm text-slate-500">There are no users yet. This account owns the system. Afterwards you create logins for your employees.</p>
      <div className="mt-5 space-y-4">
        <Field label="Your full name"><Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Login ID" hint="Your email address (e.g. superadmin@gmail.com) or a simple user name"><Input autoComplete="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '') })} /></Field>
        <Field label="Password" hint="At least 8 characters"><PasswordInput autoComplete="new-password" value={f.password} onChange={(v) => setF({ ...f, password: v })} /></Field>
        <Field label="Confirm password"><PasswordInput autoComplete="new-password" value={f.confirm} onChange={(v) => setF({ ...f, confirm: v })} /></Field>
        <Field label="4-digit PIN" hint="Used for quick re-authentication (GST sign-off, Manager overrides, shop-floor kiosk)">
          <Input inputMode="numeric" maxLength={4} value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} className="w-32 font-mono tracking-widest" />
        </Field>
      </div>
      {err && <Notice tone="bad" className="mt-4">{err}</Notice>}
      <Button type="submit" size="lg" className="mt-5 w-full" disabled={!f.name || !f.username || !f.password || f.pin.length !== 4}>Create Super Admin</Button>
    </form>
  );
}

function SignIn() {
  const db = useDb();
  const login = useStore((s) => s.login);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    try { login(username, password); }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)); setPassword(''); }
  };
  return (
    <form onSubmit={submit}>
      <div className="mb-1 flex items-center gap-2 text-brand-700"><LockKeyhole className="h-5 w-5" /><span className="text-sm font-semibold uppercase tracking-wide">{db.company.name || 'Sign in'}</span></div>
      <h1 className="text-2xl font-semibold text-slate-900">Sign in</h1>
      <div className="mt-5 space-y-4">
        <Field label="Login ID"><Input id="login-id" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label="Password"><PasswordInput id="login-password" autoComplete="current-password" value={password} onChange={setPassword} /></Field>
      </div>
      {err && <Notice tone="bad" className="mt-4">{err}</Notice>}
      <Button type="submit" size="lg" className="mt-5 w-full" disabled={!username || !password}>Sign in</Button>
      <p className="mt-4 text-sm text-slate-500">Forgot your password? Ask your Super Admin to reset it in Settings → Users.</p>
      {db.isSample && (
        <Notice tone="info" className="mt-4">Sample data is loaded. Sign in as <b>asha</b> (Super Admin), <b>vikram</b>, <b>ravi</b>, <b>priya</b> or <b>imran</b>. The password for all of them is <b>{SAMPLE_PASSWORD}</b>.</Notice>
      )}
    </form>
  );
}
