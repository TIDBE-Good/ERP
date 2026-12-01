import { forwardRef, useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, CircleDashed, Clock, Inbox, Loader2, Moon, Sun, X } from 'lucide-react';
import { toggleTheme, useTheme } from '@/lib/theme';
import { cn } from '@/lib/format';

// ───────────── Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
const variants: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 shadow-sm',
  secondary: 'bg-surface text-slate-800 border border-slate-300 hover:bg-slate-50',
  ghost: 'text-slate-700 hover:bg-slate-100',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
};
const sizes = { sm: 'h-8 px-3 text-sm gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-5 text-base gap-2', xl: 'h-16 px-6 text-lg gap-3' };

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof sizes; icon?: ReactNode; loading?: boolean }>(
  ({ variant = 'primary', size = 'md', icon, loading, className, children, disabled, ...rest }, ref) => (
    <button
      ref={ref}
      className={cn('inline-flex items-center justify-center rounded-lg font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap', variants[variant], sizes[size], className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  ),
);
Button.displayName = 'Button';

// ───────────── Card
export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl border border-slate-200 bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)]', className)} {...rest}>{children}</div>;
}
export function CardHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div className="flex items-start gap-3 min-w-0">
        {icon && <div className="mt-0.5 text-brand-700">{icon}</div>}
        <div className="min-w-0">
          <h3 className="font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

// ───────────── Status chip — icon + word, never colour alone
type Tone = 'green' | 'amber' | 'red' | 'blue' | 'grey';
const TONE_FOR: Record<string, Tone> = {
  Approved: 'green', Accepted: 'green', Paid: 'green', Closed: 'green', Confirmed: 'green', Completed: 'green', 'Vendor confirmed': 'green',
  Won: 'green', 'Converted to PO': 'green', Invoiced: 'green', Posted: 'green', Verified: 'green', OK: 'green', 'Signed off': 'green',
  'Pending approval': 'amber', Submitted: 'amber', 'QC pending': 'amber', 'Partially received': 'amber', 'Partially paid': 'amber',
  'Variance pending': 'amber', 'Partially accepted': 'amber', Quoted: 'amber', Unpaid: 'amber', 'Low stock': 'amber', 'Not verified': 'amber', Due: 'amber',
  Rejected: 'red', Cancelled: 'red', Lost: 'red', Overdue: 'red', 'Out of stock': 'red', Short: 'red',
  'In progress': 'blue', Sent: 'blue', Released: 'blue', Open: 'blue', Contacted: 'blue', Running: 'blue',
  Draft: 'grey', Planned: 'grey', New: 'grey', Paused: 'grey',
};
const toneCls: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  red: 'bg-red-50 text-red-800 ring-red-600/20',
  blue: 'bg-sky-50 text-sky-800 ring-sky-600/20',
  grey: 'bg-slate-100 text-slate-700 ring-slate-500/20',
};
const toneIcon: Record<Tone, ReactNode> = {
  green: <CheckCircle2 className="h-3.5 w-3.5" />, amber: <Clock className="h-3.5 w-3.5" />, red: <Ban className="h-3.5 w-3.5" />,
  blue: <Loader2 className="h-3.5 w-3.5" />, grey: <CircleDashed className="h-3.5 w-3.5" />,
};
export function StatusChip({ status, tone, className }: { status: string; tone?: Tone; className?: string }) {
  const t = tone ?? TONE_FOR[status] ?? 'grey';
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', toneCls[t], className)}>
      {toneIcon[t]}
      {status}
    </span>
  );
}

// ───────────── Page header
export function PageHeader({ title, subtitle, actions, crumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { label: string; to?: string }[] }) {
  return (
    <div className="mb-6">
      {crumbs && (
        <nav className="mb-2 flex items-center gap-1 text-sm text-slate-500" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5" />}
              {c.to ? <Link className="hover:text-brand-700" to={c.to}>{c.label}</Link> : <span className="text-slate-700">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1 text-slate-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

// ───────────── Form controls
export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-sm text-red-600">{error}</span> : hint ? <span className="mt-1 block text-sm text-slate-500">{hint}</span> : null}
    </label>
  );
}
const ctl = 'w-full rounded-lg border border-slate-300 bg-surface px-3 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-50';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...rest }, ref) => (
  <input ref={ref} className={cn(ctl, 'h-10', className)} {...rest} />
));
Input.displayName = 'Input';
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(ctl, 'h-10 pr-8', className)} {...rest}>{children}</select>;
}
export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(ctl, 'py-2', className)} {...rest} />;
}

// ───────────── Table
export interface Column<T> { key: string; header: ReactNode; render: (row: T) => ReactNode; align?: 'left' | 'right' | 'center'; className?: string }
export function Table<T>({ columns, rows, rowKey, onRowClick, empty }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty?: ReactNode }) {
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            {columns.map((c) => <th key={c.key} className={cn('px-4 py-2.5', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.className)}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cn('text-slate-700', onRowClick && 'cursor-pointer hover:bg-brand-50/40')}>
              {columns.map((c) => <td key={c.key} className={cn('px-4 py-3 align-middle', c.align === 'right' && 'text-right tabular-nums', c.align === 'center' && 'text-center', c.className)}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-500">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <p className="font-medium text-slate-800">{title}</p>
      {body && <p className="mt-1 max-w-md text-sm text-slate-500">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ───────────── Modal
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-950/50 p-4 pt-[8vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" className={cn('w-full rounded-xl bg-surface shadow-xl', wide ? 'max-w-3xl' : 'max-w-lg')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 rounded-b-xl">{footer}</div>}
      </div>
    </div>
  );
}

// ───────────── Stat tile
export function Stat({ label, value, sub, icon, tone = 'default', to }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'default' | 'warn' | 'bad' | 'good'; to?: string }) {
  const body = (
    <Card className={cn('p-5 h-full', to && 'transition hover:border-brand-300 hover:shadow-md')}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        {icon && <span className={cn('rounded-lg p-2', tone === 'warn' ? 'bg-amber-50 text-amber-700' : tone === 'bad' ? 'bg-red-50 text-red-700' : tone === 'good' ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-700')}>{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-1 text-sm text-slate-500">{sub}</p>}
    </Card>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'bad' | 'good'; children: ReactNode; className?: string }) {
  const cls = { info: 'bg-sky-50 text-sky-900 border-sky-200', warn: 'bg-amber-50 text-amber-900 border-amber-200', bad: 'bg-red-50 text-red-900 border-red-200', good: 'bg-emerald-50 text-emerald-900 border-emerald-200' }[tone];
  return <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm', cls, className)}>{tone !== 'good' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}{tone === 'good' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}<div>{children}</div></div>;
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode }[] }) {
  return (
    <div className="mb-4 flex gap-1 border-b border-slate-200" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', value === t.value ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Timeline({ items }: { items: { at: string; title: ReactNode; by?: string; note?: ReactNode }[] }) {
  return (
    <ol className="relative ml-2 border-l border-slate-200">
      {items.map((e, i) => (
        <li key={i} className="mb-5 ml-5 last:mb-0">
          <span className="absolute -left-[7px] mt-1 h-3.5 w-3.5 rounded-full border-2 border-surface bg-brand-600 ring-1 ring-brand-200" />
          <p className="text-sm font-medium text-slate-900">{e.title}</p>
          <p className="text-xs text-slate-500">{e.at}{e.by ? ` · ${e.by}` : ''}</p>
          {e.note && <p className="mt-1 text-sm text-slate-600">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v], i) => (
        <div key={i}>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt>
          <dd className="mt-0.5 text-sm text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? 'Search…'} className="max-w-xs" aria-label="Search" />;
}

/** Light/dark switch: a moon in light mode, a sun in dark mode. */
export function ThemeToggle({ className, onDark }: { className?: string; onDark?: boolean }) {
  const theme = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button type="button" onClick={toggleTheme} aria-label={label} title={label} aria-pressed={dark}
      className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors',
        onDark ? 'text-ink-300 hover:bg-ink-800 hover:text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900', className)}>
      {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}
