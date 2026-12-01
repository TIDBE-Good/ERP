import { useState } from 'react';
import { Building2, CheckCircle2, XCircle } from 'lucide-react';
import { STATE_CODES, suggestGstinFixes, validateGstin } from '@erp/gst-rules';
import { useAction, useCan, useDb, useStore } from '@/store/store';
import * as E from '@/domain/engine';
import { Button, Card, Field, Input, Notice, Select } from './ui';
import { cn } from '@/lib/format';

/** Typo hints (O↔0, I↔1, S↔5 …) and where to look up the correct GSTIN. */
export function GstinTypoHelp({ gstin, onPick }: { gstin: string; onPick?: (v: string) => void }) {
  const fixes = suggestGstinFixes(gstin);
  return (
    <div className="mt-1.5 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
      {fixes.length > 0 && (
        <div className="mb-1.5">
          Did you mean{' '}
          {fixes.map((x, i) => (
            <span key={x}>{i > 0 && ' or '}
              {onPick ? <button type="button" className="font-mono font-medium text-brand-700 underline" onClick={() => onPick(x)}>{x}</button> : <b className="font-mono">{x}</b>}
            </span>
          ))}? Check it against your certificate before using it.
        </div>
      )}
      Find your GSTIN on your <b>GST registration certificate (Form REG-06)</b>, any GST return, or by logging in at gst.gov.in.
      Look-alike characters are the usual mistake: <span className="font-mono">0/O, 1/I, 5/S, 8/B, 2/Z</span>.
    </div>
  );
}

/** First-run setup for a fresh company. Shown until the company has a name. GSTIN is optional. */
export function CompanySetup() {
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const logout = useStore((s) => s.logout);
  const [f, setF] = useState({ name: db.company.name, gstin: db.company.gstin, stateCode: db.company.stateCode, address: db.company.address, plant: db.company.plant, warehouse: db.company.warehouse });
  const g = f.gstin.length === 15 ? validateGstin(f.gstin) : null;
  // GSTIN is optional: blank is fine (unregistered), but a partly typed or invalid one must be fixed or cleared.
  const gstOk = f.gstin === '' || !!g?.valid;
  const canSave = !!f.name.trim() && gstOk && (f.gstin !== '' || !!STATE_CODES[f.stateCode]);

  if (!can('settings.manage')) {
    return (
      <Card className="mx-auto mt-10 max-w-lg p-8 text-center">
        <Building2 className="mx-auto h-10 w-10 text-brand-700" />
        <h1 className="mt-3 text-xl font-semibold text-slate-900">Company setup needed</h1>
        <p className="mt-2 text-slate-600">Your Super Admin or an Admin has to enter the company details before anyone can use the system.</p>
        <Button className="mt-5" variant="secondary" onClick={logout}>Sign out</Button>
      </Card>
    );
  }

  return (
    <div className="mx-auto mt-6 max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Set up your company</h1>
      <p className="mt-1 text-slate-500">Your Super Admin account is ready. Now enter your company details. You can change them later in Settings.</p>
      <Card className="mt-6 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Company name" className="sm:col-span-2"><Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Shree Ganesh Engineering Pvt Ltd" /></Field>
          <Field label="GSTIN (optional)" className="sm:col-span-2" hint="Leave blank if your business is not GST-registered. If entered, the state and PAN are read from it.">
            <Input className="font-mono tracking-widest" maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="15 characters, from your GST certificate" />
          </Field>
          {f.gstin.length > 0 && f.gstin.length < 15 && <p className="-mt-2 text-sm text-slate-500 sm:col-span-2">{f.gstin.length}/15 characters</p>}
          {g && (
            <div className="-mt-2 sm:col-span-2">
              <p className={cn('flex items-start gap-1.5 text-sm', g.valid ? 'text-emerald-700' : 'text-red-700')}>
                {g.valid ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{g.valid ? `${g.stateName} (state ${g.stateCode}) · PAN ${g.pan}` : g.error}</span>
              </p>
              {!g.valid && <GstinTypoHelp gstin={f.gstin} onPick={(v) => setF({ ...f, gstin: v })} />}
            </div>
          )}
          {f.gstin === '' && (
            <>
              <Field label="State" className="sm:col-span-2" hint="Needed to work out where supplies go, even without a GSTIN.">
                <Select value={f.stateCode} onChange={(e) => setF({ ...f, stateCode: e.target.value })}>
                  <option value="">Select your state…</option>
                  {Object.entries(STATE_CODES).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </Select>
              </Field>
              <Notice tone="warn" className="sm:col-span-2">
                Without a GSTIN you're treated as <b>not GST-registered</b>: sales are issued as a <b>Bill of Supply</b> with no GST, and GST returns are switched off.
                Purchases still show the GST your suppliers charge. Add your GSTIN later in Settings once you register.
              </Notice>
            </>
          )}
          <Field label="Registered address" className="sm:col-span-2"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="Plant / branch name"><Input value={f.plant} onChange={(e) => setF({ ...f, plant: e.target.value })} /></Field>
          <Field label="Main warehouse"><Input value={f.warehouse} onChange={(e) => setF({ ...f, warehouse: e.target.value })} /></Field>
        </div>
        <Notice tone="info" className="mt-5">
          After this, set up in order: <b>items</b> (Stock → Items → New item), <b>opening stock</b> (open an item → Add opening stock),
          <b> suppliers and customers</b>, then your first purchase order or bill. Create logins for your employees in Settings → Users.
        </Notice>
        <Button size="lg" className="mt-5" disabled={!canSave}
          onClick={() => act((c) => E.updateCompany(c, f), 'Company set up', 'Next: add your items under Stock → Items & stock.')}>
          Save and continue
        </Button>
      </Card>
    </div>
  );
}
