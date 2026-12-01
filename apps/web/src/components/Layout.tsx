import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Building2, ChevronDown, ChevronsLeft, ChevronsRight, CheckCircle2, Command, Info, Inbox, KeyRound, LogOut, Search, Sparkles, X, XCircle } from 'lucide-react';
import * as E from '@/domain/engine';
import { Button, Field, Input, Modal, ThemeToggle } from './ui';
import { useAction, useCan, useDb, useStore, useToasts, useUser } from '@/store/store';
import { NAV } from './nav';
import { cn } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/rbac';
import { CommandBar } from './CommandBar';
import { Assistant } from './Assistant';
import { usePendingApprovals, useNotifications } from './selectors';
import { CompanySetup } from './CompanySetup';

export function Layout() {
  const collapsed = useStore((s) => s.sidebarCollapsed);
  const setCommand = useStore((s) => s.setCommand);
  const setAssistant = useStore((s) => s.setAssistant);
  const assistantOpen = useStore((s) => s.assistantOpen);
  const needsSetup = useStore((s) => !s.db.company.name);
  const loc = useLocation();

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCommand(true); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setAssistant(!useStore.getState().assistantOpen); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [setCommand, setAssistant]);

  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar />
      <div className={cn('flex min-w-0 flex-1 flex-col transition-[margin]', collapsed ? 'lg:ml-[72px]' : 'lg:ml-64', assistantOpen && 'xl:mr-[420px]')}>
        <Topbar />
        <DemoBanner />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {needsSetup ? <CompanySetup /> : <Outlet />}
        </main>
      </div>
      <CommandBar />
      <Assistant />
      {!assistantOpen && (
        <button onClick={() => setAssistant(true)} aria-label="Open AI assistant (Ctrl+J)"
          className="fixed bottom-5 right-5 z-30 flex h-14 items-center gap-2 rounded-full bg-brand-700 px-5 text-white shadow-lg shadow-brand-900/20 hover:bg-brand-800">
          <Sparkles className="h-5 w-5" /> <span className="font-medium">Ask AI</span>
        </button>
      )}
      <Toaster />
    </div>
  );
}

function Sidebar() {
  const collapsed = useStore((s) => s.sidebarCollapsed);
  const toggle = useStore((s) => s.toggleSidebar);
  const mode = useStore((s) => s.mode);
  const can = useCan();
  const db = useDb();
  return (
    <aside className={cn('fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-slate-200 bg-surface lg:flex', collapsed ? 'w-[72px]' : 'w-64')}>
      <div className="flex h-16 items-center gap-2.5 border-b border-slate-100 px-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-700 font-bold text-white">E</div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">Ai powered ERP</p>
            <p className="truncate text-xs text-slate-500">{db.company.plant}</p>
          </div>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Main">
        {NAV.map((g) => {
          const links = g.links.filter((l) => can(l.perm));
          if (!links.length) return null;
          const Icon = g.icon;
          return (
            <div key={g.label} className="mb-3">
              {!collapsed ? (
                <p className="mb-1 flex items-center gap-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400"><Icon className="h-3.5 w-3.5" />{g.label}</p>
              ) : <div className="mx-auto mb-1 flex justify-center text-slate-400" title={g.label}><Icon className="h-4 w-4" /></div>}
              {links.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} title={collapsed ? (mode === 'simple' && l.simple ? l.simple : l.label) : undefined}
                  className={({ isActive }) => cn('flex items-center rounded-md px-2 py-1.5 text-sm', collapsed && 'justify-center',
                    isActive ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                  {collapsed ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : (mode === 'simple' && l.simple ? l.simple : l.label)}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <button onClick={toggle} className="flex h-11 items-center justify-center gap-2 border-t border-slate-100 text-sm text-slate-500 hover:bg-slate-50" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
      </button>
    </aside>
  );
}

function Topbar() {
  const db = useDb();
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const setCommand = useStore((s) => s.setCommand);
  const can = useCan();
  const pending = usePendingApprovals();
  const notes = useNotifications();
  const [bell, setBell] = useState(false);
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-surface/90 px-4 backdrop-blur sm:px-6">
      <div className="hidden min-w-0 max-w-[280px] shrink items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-sm md:flex" title={`${db.company.name} · ${db.company.plant}`}>
        <Building2 className="h-4 w-4 text-slate-500" />
        <span className="truncate font-medium text-slate-800">{db.company.name || 'Company not set up'}</span>
        <span className="text-slate-400">·</span>
        <span className="truncate text-slate-600">{db.company.plant}</span>
      </div>
      <button onClick={() => setCommand(true)} className="flex h-10 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-500 hover:border-slate-300 md:max-w-md">
        <Search className="h-4 w-4 shrink-0" /> <span className="flex-1 truncate whitespace-nowrap text-left">Search or jump to…</span>
        <kbd className="hidden items-center gap-0.5 rounded border border-slate-300 bg-surface px-1.5 text-[11px] font-medium sm:flex"><Command className="h-3 w-3" />K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <ThemeToggle />
        <div className="hidden rounded-lg border border-slate-200 p-0.5 text-sm sm:flex" role="group" aria-label="Interface mode">
          {(['simple', 'advanced'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cn('rounded-md px-3 py-1 capitalize', mode === m ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100')}>{m}</button>
          ))}
        </div>
        {can('approvals.view') && (
          <Link to="/app/approvals" className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`${pending.length} approvals waiting`}>
            <Inbox className="h-5 w-5" />
            {pending.length > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold text-white">{pending.length}</span>}
          </Link>
        )}
        <div className="relative">
          <button onClick={() => setBell(!bell)} className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Notifications">
            <Bell className="h-5 w-5" />
            {notes.length > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-red-500 px-1.5 text-[11px] font-semibold text-white">{notes.length}</span>}
          </button>
          {bell && (
            <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-surface p-2 shadow-xl" onMouseLeave={() => setBell(false)}>
              <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Needs attention</p>
              {notes.length === 0 && <p className="px-2 py-4 text-sm text-slate-500">All clear.</p>}
              {notes.map((n, i) => (
                <button key={i} onClick={() => { setBell(false); navigate(n.to); }} className="block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-50">
                  <p className="font-medium text-slate-800">{n.title}</p>
                  <p className="text-slate-500">{n.body}</p>
                </button>
              ))}
            </div>
          )}
        </div>
        <ProfileMenu />
      </div>
    </header>
  );
}

function ProfileMenu() {
  const user = useUser();
  const logout = useStore((s) => s.logout);
  const act = useAction();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState<{ current: string; next: string; confirm: string } | null>(null);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg border border-slate-200 py-1 pl-1 pr-2 hover:bg-slate-50" aria-haspopup="menu" aria-expanded={open}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">{user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
        <span className="hidden text-left sm:block"><span className="block max-w-[150px] truncate text-sm font-medium leading-tight text-slate-800">{user.name}</span><span className="block text-xs leading-tight text-slate-500">{ROLE_LABEL[user.role]}</span></span>
        <ChevronDown className="h-4 w-4 text-slate-500" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-60 rounded-xl border border-slate-200 bg-surface p-1.5 shadow-xl" onMouseLeave={() => setOpen(false)}>
          <div className="px-3 py-2"><p className="text-sm font-medium text-slate-900">{user.name}</p><p className="truncate text-xs text-slate-500">{user.username} · {ROLE_LABEL[user.role]}</p></div>
          <button role="menuitem" onClick={() => { setOpen(false); setPw({ current: '', next: '', confirm: '' }); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"><KeyRound className="h-4 w-4" /> Change password</button>
          <button role="menuitem" onClick={() => { setOpen(false); logout(); navigate('/app'); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"><LogOut className="h-4 w-4" /> Sign out</button>
        </div>
      )}
      <Modal open={!!pw} onClose={() => setPw(null)} title="Change password" footer={<><Button variant="secondary" onClick={() => setPw(null)}>Cancel</Button>
        <Button onClick={() => { if (!pw) return; if (pw.next !== pw.confirm) { act(() => { throw new Error('The new passwords do not match.'); }); return; } if (act((c) => E.changeOwnPassword(c, pw.current, pw.next), 'Password changed')) setPw(null); }}>Save</Button></>}>
        {pw && <div className="space-y-3">
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <Field label="Confirm new password"><Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}

function DemoBanner() {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('demo-banner') === '1');
  if (hidden) return null;
  return (
    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-900">
      <Info className="h-4 w-4 shrink-0" />
      <span><b>Local mode.</b> No API server is connected: data and accounts are stored only in this browser, WhatsApp/email/IRP are mocked, and the AI assistant is rule-based.</span>
      <button onClick={() => { sessionStorage.setItem('demo-banner', '1'); setHidden(true); }} className="ml-auto rounded p-1 hover:bg-amber-100" aria-label="Dismiss"><X className="h-4 w-4" /></button>
    </div>
  );
}

function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cn('pointer-events-auto flex items-start gap-3 rounded-xl border bg-surface p-3.5 shadow-lg', t.kind === 'error' ? 'border-red-200' : t.kind === 'success' ? 'border-emerald-200' : 'border-slate-200')}>
          {t.kind === 'error' ? <XCircle className="mt-0.5 h-5 w-5 text-red-600" /> : t.kind === 'success' ? <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" /> : <Info className="mt-0.5 h-5 w-5 text-sky-600" />}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-900">{t.title}</p>
            {t.body && <p className="mt-0.5 text-sm text-slate-600">{t.body}</p>}
          </div>
          <button onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss"><X className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · Ai powered ERP`; }, [title]);
}

