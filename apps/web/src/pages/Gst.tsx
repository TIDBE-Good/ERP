import { useMemo, useState } from 'react';
import { CheckCircle2, Download, ShieldCheck, XCircle } from 'lucide-react';
import { D, STATE_CODES, isValidInvoiceNumber, sum, validateGstin, computeLine } from '@erp/gst-rules';
import { useAction, useCan, useDb, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import type { DB, Invoice } from '@/domain/types';
import { Button, Card, CardHeader, EmptyState, Field, Input, Modal, Notice, PageHeader, Select, StatusChip, Table, Tabs } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { GstinTypoHelp } from '@/components/CompanySetup';
import { cn, downloadFile, fmtDate, fmtDateTime, inr, istDayKey } from '@/lib/format';

/** Latest version of a compliance rule effective on a date. */
export function ruleValue(db: DB, key: string, on = istDayKey(new Date())) {
  return db.compliance.filter((r) => r.key === key && r.effectiveFrom <= on).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.createdAt.localeCompare(a.createdAt))[0];
}

const monthKey = (iso: string) => istDayKey(iso).slice(0, 7);
const toNum = (s: string) => (/^\d+(\.\d+)?$/.test(s) ? D(s) : null);

function buildGstr1(db: DB, period: string) {
  const inv = db.invoices.filter((i) => monthKey(i.date) === period);
  const b2clRule = ruleValue(db, 'b2cl_threshold');
  const b2clLimit = b2clRule ? toNum(b2clRule.value) : null;
  const b2b = inv.filter((i) => i.customerGstin);
  const b2cl = inv.filter((i) => !i.customerGstin && !i.intraState && b2clLimit && D(i.grandTotal).gt(b2clLimit));
  const b2cs = inv.filter((i) => !b2b.includes(i) && !b2cl.includes(i));
  const b2csAgg = new Map<string, { pos: string; rate: string; taxable: ReturnType<typeof D>; cgst: ReturnType<typeof D>; sgst: ReturnType<typeof D>; igst: ReturnType<typeof D> }>();
  for (const i of b2cs) for (const l of i.lines) {
    const k = `${i.posStateCode}|${l.gstRate}`;
    const e = b2csAgg.get(k) ?? { pos: i.posStateCode, rate: l.gstRate, taxable: D(0), cgst: D(0), sgst: D(0), igst: D(0) };
    e.taxable = e.taxable.plus(l.taxable); e.cgst = e.cgst.plus(l.cgst); e.sgst = e.sgst.plus(l.sgst); e.igst = e.igst.plus(l.igst);
    b2csAgg.set(k, e);
  }
  const hsn = new Map<string, { hsn: string; rate: string; uom: string; qty: ReturnType<typeof D>; taxable: ReturnType<typeof D>; cgst: ReturnType<typeof D>; sgst: ReturnType<typeof D>; igst: ReturnType<typeof D> }>();
  for (const i of inv) for (const l of i.lines) {
    const k = `${l.hsn}|${l.gstRate}`;
    const e = hsn.get(k) ?? { hsn: l.hsn, rate: l.gstRate, uom: l.uom, qty: D(0), taxable: D(0), cgst: D(0), sgst: D(0), igst: D(0) };
    e.qty = e.qty.plus(l.qty); e.taxable = e.taxable.plus(l.taxable); e.cgst = e.cgst.plus(l.cgst); e.sgst = e.sgst.plus(l.sgst); e.igst = e.igst.plus(l.igst);
    hsn.set(k, e);
  }
  // Validation report
  const issues: { inv: string; msg: string }[] = [];
  for (const i of inv) {
    if (i.customerGstin && !validateGstin(i.customerGstin).valid) issues.push({ inv: i.no, msg: `Customer GSTIN invalid: ${validateGstin(i.customerGstin).error}` });
    if (!isValidInvoiceNumber(i.no)) issues.push({ inv: i.no, msg: 'Invoice number breaks Rule 46' });
    for (const l of i.lines) {
      const re = computeLine({ qty: l.qty, rate: l.rate, gstRate: l.gstRate, discountPct: l.discountPct }, i.intraState);
      if (re.taxable !== l.taxable || re.tax !== D(l.cgst).plus(l.sgst).plus(l.igst).toFixed(2)) issues.push({ inv: i.no, msg: `Tax arithmetic mismatch on ${l.name}` });
      if (l.hsn.length < 4) issues.push({ inv: i.no, msg: `HSN ${l.hsn} shorter than 4 digits` });
    }
  }
  const nos = inv.map((i) => i.no).sort();
  return { inv, b2b, b2cl, b2cs, b2csAgg: [...b2csAgg.values()], hsn: [...hsn.values()], issues, docs: { from: nos[0], to: nos[nos.length - 1], count: nos.length }, b2clRule };
}

export function GstReturns() {
  useTitle('GST returns');
  const db = useDb();
  const can = useCan();
  const user = useUser();
  const act = useAction();
  const months = useMemo(() => [...new Set(db.invoices.map((i) => monthKey(i.date)))].sort().reverse(), [db.invoices]);
  const [period, setPeriod] = useState(months[0] ?? istDayKey(new Date()).slice(0, 7));
  const [tab, setTab] = useState<'gstr1' | '3b'>('gstr1');
  const [signoff, setSignoff] = useState<null | 'GSTR-1' | 'GSTR-3B'>(null);
  const [pin, setPin] = useState('');
  const r = useMemo(() => buildGstr1(db, period), [db, period]);
  if (!db.company.gstin) {
    return (
      <div>
        <PageHeader title="GST returns" />
        <Card><EmptyState title="Your company isn't GST-registered" body="No GSTIN is set, so sales are issued as Bills of Supply without GST and there are no GSTR-1 or GSTR-3B returns to prepare. Once you register, add your GSTIN in Settings → Company, and new sales will be Tax Invoices." /></Card>
      </div>
    );
  }
  const outTax = { taxable: sum(r.inv.map((i) => i.taxable)), cgst: sum(r.inv.map((i) => i.cgst)), sgst: sum(r.inv.map((i) => i.sgst)), igst: sum(r.inv.map((i) => i.igst)) };
  const signed = (t: 'GSTR-1' | 'GSTR-3B') => db.gstSignoffs.find((s) => s.period === period && s.type === t);
  const [y, m] = period.split('-');
  const fp = `${m}${y}`;

  const exportJson = () => {
    const sum2 = (xs: string[]) => Number(sum(xs).toFixed(2));
    const json = {
      gstin: db.company.gstin, fp, version: 'GST3.1.x (verify against the current offline tool schema before upload)',
      b2b: Object.values(r.b2b.reduce<Record<string, { ctin: string; inv: unknown[] }>>((acc, i) => {
        (acc[i.customerGstin!] ??= { ctin: i.customerGstin!, inv: [] }).inv.push({ inum: i.no, idt: fmtDate(i.date).replace(/-/g, '-'), val: Number(i.grandTotal), pos: i.posStateCode, rchrg: 'N', inv_typ: 'R',
          itms: i.lines.map((l, n) => ({ num: n + 1, itm_det: { rt: Number(l.gstRate), txval: Number(l.taxable), iamt: Number(l.igst), camt: Number(l.cgst), samt: Number(l.sgst), csamt: 0 } })) });
        return acc;
      }, {})),
      b2cl: r.b2cl.map((i) => ({ pos: i.posStateCode, inv: [{ inum: i.no, idt: fmtDate(i.date), val: Number(i.grandTotal), itms: i.lines.map((l, n) => ({ num: n + 1, itm_det: { rt: Number(l.gstRate), txval: Number(l.taxable), iamt: Number(l.igst), csamt: 0 } })) }] })),
      b2cs: r.b2csAgg.map((b) => ({ sply_ty: b.pos === db.company.stateCode ? 'INTRA' : 'INTER', pos: b.pos, typ: 'OE', rt: Number(b.rate), txval: Number(b.taxable.toFixed(2)), iamt: Number(b.igst.toFixed(2)), camt: Number(b.cgst.toFixed(2)), samt: Number(b.sgst.toFixed(2)), csamt: 0 })),
      hsn: { data: r.hsn.map((h, n) => ({ num: n + 1, hsn_sc: h.hsn, uqc: h.uom.toUpperCase().slice(0, 3), qty: Number(h.qty.toFixed(3)), rt: Number(h.rate), txval: Number(h.taxable.toFixed(2)), iamt: Number(h.igst.toFixed(2)), camt: Number(h.cgst.toFixed(2)), samt: Number(h.sgst.toFixed(2)), csamt: 0 })) },
      doc_issue: { doc_det: [{ doc_num: 1, docs: [{ num: 1, from: r.docs.from, to: r.docs.to, totnum: r.docs.count, cancel: 0, net_issue: r.docs.count }] }] },
      _totals: { taxable: sum2(r.inv.map((i) => i.taxable)) },
    };
    downloadFile(`GSTR1_${db.company.gstin}_${fp}.json`, JSON.stringify(json, null, 2), 'application/json');
  };

  return (
    <div>
      <PageHeader title="GST returns" subtitle="Prepared from finalized invoices. Every export and sign-off is written to the audit ledger."
        actions={<Select className="w-44" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Return period">
          {(months.length ? months : [period]).map((mm) => <option key={mm} value={mm}>{new Date(`${mm}-01T00:00:00+05:30`).toLocaleString('en-IN', { month: 'long', year: 'numeric' })}</option>)}
        </Select>} />
      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card className="p-4"><p className="text-sm text-slate-500">Invoices in period</p><p className="text-2xl font-semibold">{r.inv.length}</p></Card>
        <Card className="p-4"><p className="text-sm text-slate-500">Validation</p><p className={cn('flex items-center gap-1.5 text-lg font-semibold', r.issues.length ? 'text-red-700' : 'text-emerald-700')}>{r.issues.length ? <><XCircle className="h-5 w-5" />{r.issues.length} issue(s)</> : <><CheckCircle2 className="h-5 w-5" />All passed</>}</p></Card>
        <Card className="p-4"><p className="text-sm text-slate-500">GSTR-1</p><p className="mt-1">{signed('GSTR-1') ? <StatusChip status="Signed off" /> : <StatusChip status="Not verified" tone="amber" />}</p></Card>
        <Card className="p-4"><p className="text-sm text-slate-500">GSTR-3B</p><p className="mt-1">{signed('GSTR-3B') ? <StatusChip status="Signed off" /> : <StatusChip status="Not verified" tone="amber" />}</p></Card>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'gstr1', label: 'GSTR-1 (outward supplies)' }, { value: '3b', label: 'GSTR-3B summary' }]} />
      {tab === 'gstr1' && (
        <div className="space-y-6">
          {r.inv.length === 0 ? <Card><EmptyState title="No invoices in this period" /></Card> : <>
            {r.issues.length > 0 && <Notice tone="bad">{r.issues.map((x, i) => <div key={i}>{x.inv}: {x.msg}</div>)}</Notice>}
            <div className="flex flex-wrap gap-2">
              <Button icon={<Download className="h-4 w-4" />} disabled={r.issues.length > 0} onClick={exportJson}>Download GSTR-1 JSON</Button>
              {can('gst.signoff') && !signed('GSTR-1') && <Button variant="secondary" icon={<ShieldCheck className="h-4 w-4" />} onClick={() => { setSignoff('GSTR-1'); setPin(''); }}>Sign off GSTR-1</Button>}
            </div>
            <Card><CardHeader title={`B2B — ${r.b2b.length} invoices`} subtitle="Registered customers" />
              <Table rowKey={(i: Invoice) => i.id} rows={r.b2b} empty={<p className="px-5 py-4 text-sm text-slate-500">None</p>} columns={[
                { key: 'g', header: 'GSTIN', render: (i) => <span className="font-mono text-xs">{i.customerGstin}</span> }, { key: 'n', header: 'Invoice', render: (i) => i.no },
                { key: 'd', header: 'Date', render: (i) => fmtDate(i.date) }, { key: 'p', header: 'POS', render: (i) => `${i.posStateCode}-${STATE_CODES[i.posStateCode]}` },
                { key: 't', header: 'Taxable', align: 'right', render: (i) => inr(i.taxable) }, { key: 'x', header: 'Tax', align: 'right', render: (i) => inr(D(i.cgst).plus(i.sgst).plus(i.igst)) }, { key: 'v', header: 'Value', align: 'right', render: (i) => inr(i.grandTotal) }]} />
            </Card>
            <Card><CardHeader title={`B2CL — ${r.b2cl.length} invoices`} subtitle={`Inter-state B2C above ${r.b2clRule ? inr(r.b2clRule.value, { decimals: 0 }) : '(rule missing!)'} — threshold from compliance rules, effective ${r.b2clRule ? fmtDate(r.b2clRule.effectiveFrom) : '—'}`} />
              {r.b2cl.length === 0 && <p className="px-5 py-4 text-sm text-slate-500">None</p>}
            </Card>
            <Card><CardHeader title="B2CS — summary by place of supply & rate" />
              <Table rowKey={(b) => b.pos + b.rate} rows={r.b2csAgg} columns={[
                { key: 'p', header: 'Place of supply', render: (b) => `${b.pos}-${STATE_CODES[b.pos]}` }, { key: 'r', header: 'Rate', render: (b) => `${b.rate}%` },
                { key: 't', header: 'Taxable', align: 'right', render: (b) => inr(b.taxable) }, { key: 'c', header: 'CGST', align: 'right', render: (b) => inr(b.cgst) },
                { key: 's', header: 'SGST', align: 'right', render: (b) => inr(b.sgst) }, { key: 'i', header: 'IGST', align: 'right', render: (b) => inr(b.igst) }]} />
            </Card>
            <Card><CardHeader title="HSN summary" />
              <Table rowKey={(h) => h.hsn + h.rate} rows={r.hsn} columns={[
                { key: 'h', header: 'HSN', render: (h) => h.hsn }, { key: 'r', header: 'Rate', render: (h) => `${h.rate}%` }, { key: 'u', header: 'UQC', render: (h) => h.uom.toUpperCase() },
                { key: 'q', header: 'Qty', align: 'right', render: (h) => h.qty.toString() }, { key: 't', header: 'Taxable', align: 'right', render: (h) => inr(h.taxable) },
                { key: 'x', header: 'Tax', align: 'right', render: (h) => inr(h.cgst.plus(h.sgst).plus(h.igst)) }]} />
            </Card>
            <Card className="p-5 text-sm"><b>Documents issued:</b> {r.docs.from} to {r.docs.to} · {r.docs.count} issued · 0 cancelled</Card>
          </>}
        </div>
      )}
      {tab === '3b' && (
        <Card className="p-6">
          <h3 className="font-semibold text-slate-900">GSTR-3B draft — {period}</h3>
          <table className="mt-4 w-full max-w-3xl text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-slate-500"><th className="py-2">Section</th><th className="text-right">Taxable</th><th className="text-right">IGST</th><th className="text-right">CGST</th><th className="text-right">SGST</th></tr></thead>
            <tbody>
              <tr className="border-b border-slate-100"><td className="py-2">3.1(a) Outward taxable supplies</td><td className="text-right">{inr(outTax.taxable)}</td><td className="text-right">{inr(outTax.igst)}</td><td className="text-right">{inr(outTax.cgst)}</td><td className="text-right">{inr(outTax.sgst)}</td></tr>
              <tr className="border-b border-slate-100"><td className="py-2">4(A)(5) ITC — all other</td><td className="text-right">—</td><td className="text-right">{inr(0)}</td><td className="text-right">{inr(0)}</td><td className="text-right">{inr(0)}</td></tr>
              <tr className="font-semibold"><td className="py-2">Net tax payable</td><td /><td className="text-right">{inr(outTax.igst)}</td><td className="text-right">{inr(outTax.cgst)}</td><td className="text-right">{inr(outTax.sgst)}</td></tr>
            </tbody>
          </table>
          <Notice tone="warn" className="mt-4 max-w-3xl">ITC shows zero because supplier bills (purchase invoices) aren't captured yet. Don't file from this draft until purchase invoices and the GSTR-2B match are in place.</Notice>
          {can('gst.signoff') && !signed('GSTR-3B') && <Button className="mt-4" variant="secondary" icon={<ShieldCheck className="h-4 w-4" />} onClick={() => { setSignoff('GSTR-3B'); setPin(''); }}>Sign off GSTR-3B draft</Button>}
          {signed('GSTR-3B') && <p className="mt-4 text-sm text-slate-600">Signed off by {E.userName(db, signed('GSTR-3B')!.by)} on {fmtDateTime(signed('GSTR-3B')!.at)}</p>}
        </Card>
      )}
      <Modal open={!!signoff} onClose={() => setSignoff(null)} title={`Sign off ${signoff} for ${period}`} footer={<><Button variant="secondary" onClick={() => setSignoff(null)}>Cancel</Button>
        <Button onClick={() => {
          if (pin !== user.pin) { act(() => { throw new E.DomainError('Re-authentication failed.'); }); return; }
          if (act((c) => E.gstSignoff(c, period, signoff!, `${r.inv.length} invoices, taxable ${outTax.taxable.toFixed(2)}`), `${signoff} signed off`)) setSignoff(null);
        }}>Confirm sign-off</Button></>}>
        <p className="text-sm text-slate-600">Sign-off needs you to re-authenticate. In production this is a TOTP MFA prompt. In local mode, enter your own 4-digit PIN.</p>
        <Field label="PIN" className="mt-3"><Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></Field>
      </Modal>
    </div>
  );
}

export function ComplianceRules() {
  useTitle('Compliance rules');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const [edit, setEdit] = useState<string | null>(null);
  const [f, setF] = useState({ value: '', effectiveFrom: istDayKey(new Date()), source: '' });
  const keys = [...new Set(db.compliance.map((r) => r.key))];
  const current = keys.map((k) => ruleValue(db, k) ?? db.compliance.find((r) => r.key === k)!);
  const editing = edit ? current.find((r) => r.key === edit) : undefined;
  return (
    <div>
      <PageHeader title="Compliance rules" subtitle="Thresholds, windows and frequencies are dated config, never hardcoded. A change adds a new dated version and keeps the old one." />
      <Notice tone="warn" className="mb-5">Seed values must be checked against the official GST, IRP and e-Way Bill portals before go-live. Mark each rule verified once it has been checked.</Notice>
      <Card>
        <Table rowKey={(r) => r.id} rows={current} columns={[
          { key: 'l', header: 'Rule', render: (r) => <span><span className="font-medium text-slate-900">{r.label}</span><span className="block font-mono text-xs text-slate-500">{r.key}</span></span> },
          { key: 'v', header: 'Current value', render: (r) => r.value },
          { key: 'e', header: 'Effective from', render: (r) => fmtDate(r.effectiveFrom) },
          { key: 's', header: 'Source', render: (r) => <span className="text-xs text-slate-500">{r.source}</span> },
          { key: 'h', header: 'Versions', align: 'right', render: (r) => db.compliance.filter((x) => x.key === r.key).length },
          { key: 'st', header: '', render: (r) => <StatusChip status={r.verified ? 'Verified' : 'Not verified'} /> },
          { key: 'a', header: '', align: 'right', render: (r) => can('compliance.edit') && <div className="flex justify-end gap-1">
            {!r.verified && <Button size="sm" variant="ghost" onClick={() => act((c) => E.verifyComplianceRule(c, r.id), 'Marked verified')}>Verify</Button>}
            <Button size="sm" variant="secondary" onClick={() => { setEdit(r.key); setF({ value: r.value, effectiveFrom: istDayKey(new Date()), source: r.source }); }}>New version</Button>
          </div> },
        ]} />
      </Card>
      {!can('compliance.edit') && <p className="mt-3 text-sm text-slate-500">Only Super Admin can change compliance rules.</p>}
      <Modal open={!!editing} onClose={() => setEdit(null)} title={`New version: ${editing?.label}`} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button onClick={() => { if (editing && act((c) => E.addComplianceRule(c, { key: editing.key, label: editing.label, ...f }), 'New dated version saved')) setEdit(null); }}>Save version</Button></>}>
        <div className="space-y-3">
          <Field label="Value"><Input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          <Field label="Effective from"><Input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field>
          <Field label="Source URL / notification" hint="Required. Link the official notification or advisory."><Input value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

export function GstinChecker() {
  useTitle('GSTIN checker');
  const db = useDb();
  const [g, setG] = useState('');
  const r = g.length >= 15 ? validateGstin(g) : null;
  const match = r?.valid ? db.parties.find((p) => p.gstin === g.trim().toUpperCase()) : undefined;
  return (
    <div className="max-w-2xl">
      <PageHeader title="GSTIN checker" subtitle="Checks the format, state code and check digit offline. Live status needs the GSP/portal API, which isn't connected." />
      <Card className="p-6">
        <Field label="GSTIN"><Input className="h-14 font-mono text-xl tracking-widest" maxLength={15} value={g} onChange={(e) => setG(e.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="15-character GSTIN" /></Field>
        {r && (
          <div className={cn('mt-4 rounded-xl border p-4', r.valid ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50')}>
            <p className={cn('flex items-center gap-2 font-semibold', r.valid ? 'text-emerald-800' : 'text-red-800')}>{r.valid ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}{r.valid ? 'Structurally valid' : 'Invalid'}</p>
            {r.valid ? <p className="mt-1 text-sm text-emerald-900">State {r.stateCode} — {r.stateName} · PAN {r.pan}{match ? ` · matches ${match.kind} “${match.name}”` : ''}</p> : <><p className="mt-1 text-sm text-red-900">{r.error}</p><GstinTypoHelp gstin={g} onPick={setG} /></>}
          </div>
        )}
      </Card>
    </div>
  );
}
