import { D, type Num } from '@erp/gst-rules';

/** Groups an integer string the Indian way: 1234567 → 12,34,567 */
function groupIndian(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** ₹12,34,567.00 — formatted from a decimal string, no float conversion. */
export function inr(v: Num | null | undefined, opts: { decimals?: number; symbol?: boolean } = {}): string {
  const decimals = opts.decimals ?? 2;
  const d = D(v ?? 0);
  const neg = d.isNegative() && !d.isZero();
  const fixed = d.abs().toFixed(decimals);
  const [i, f] = fixed.split('.');
  const body = groupIndian(i) + (f ? `.${f}` : '');
  return `${neg ? '−' : ''}${opts.symbol === false ? '' : '₹'}${body}`;
}

/** Compact lakh/crore display for KPI tiles: ₹18.4 L, ₹2.1 Cr */
export function inrCompact(v: Num): string {
  const d = D(v);
  const a = d.abs();
  const sign = d.isNegative() && !d.isZero() ? '−' : '';
  if (a.gte(1e7)) return `${sign}₹${a.dividedBy(1e7).toDecimalPlaces(2).toString()} Cr`;
  if (a.gte(1e5)) return `${sign}₹${a.dividedBy(1e5).toDecimalPlaces(2).toString()} L`;
  return `${sign}${inr(a, { decimals: 0 })}`;
}

export function qty(v: Num, uom?: string): string {
  const d = D(v);
  const s = d.isInteger() ? groupIndian(d.abs().toFixed(0)) : d.abs().toDecimalPlaces(3).toString();
  return `${d.isNegative() ? '−' : ''}${s}${uom ? ` ${uom}` : ''}`;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

/** DD-MMM-YYYY in IST */
export function fmtDate(iso: string | number | Date): string {
  const parts = dateFmt.formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
}

export function fmtDateTime(iso: string | number | Date): string {
  return `${fmtDate(iso)} ${timeFmt.format(new Date(iso)).toUpperCase()}`;
}

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** YYYY-MM-DD key in IST */
export function istDayKey(iso: string | Date): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export function cn(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}

export function downloadFile(name: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}
