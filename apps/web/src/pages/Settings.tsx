import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ShieldCheck, UserPlus, XCircle } from 'lucide-react';
import { STATE_CODES } from '@erp/gst-rules';
import { toast, useAction, useCan, useDb, useStore, useUser } from '@/store/store';
import { SAMPLE_PASSWORD } from '@/domain/seed';
import * as E from '@/domain/engine';
import { ROLE_LABEL, type Role } from '@/lib/rbac';
import { Button, Card, CardHeader, Field, Input, KV, Modal, Notice, PageHeader, Select, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { fmtDateTime, inr } from '@/lib/format';

export function SettingsPage() {
  useTitle('Settings');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const me = useUser();
  const loadSampleData = useStore((s) => s.loadSampleData);
  const eraseAll = useStore((s) => s.eraseAll);
  const navigate = useNavigate();
  const s = db.settings;
  const [f, setF] = useState({ poApprovalLimit: s.poApprovalLimit, prAutoApproveLimit: s.prAutoApproveLimit, rateAnomalyPct: s.rateAnomalyPct, overReceiptTolerancePct: s.overReceiptTolerancePct, lockedThrough: s.lockedThrough ?? '' });
  const [co, setCo] = useState({ name: db.company.name, gstin: db.company.gstin, stateCode: db.company.stateCode, address: db.company.address, plant: db.company.plant, warehouse: db.company.warehouse });
  const [confirm, setConfirm] = useState<null | 'sample' | 'erase'>(null);
  const [typed, setTyped] = useState('');
  const manage = can('settings.manage');
  const isSuper = me.role === 'super_admin';
  const num = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(/[^0-9.]/g, '') });

  const replaceData = (kind: 'sample' | 'erase') => {
    setConfirm(null);
    setTyped('');
    navigate('/app');
    if (kind === 'sample') loadSampleData(); else eraseAll();
    toast.success(kind === 'sample' ? 'Sample data loaded' : 'Everything erased', kind === 'sample' ? 'Sign in with one of the sample accounts.' : 'Create your Super Admin account to start fresh.');
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Company & settings" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Company" subtitle={manage ? 'State and PAN come from the GSTIN' : undefined} />
          {manage ? (
            <div className="grid grid-cols-2 gap-4 p-5">
              <Field label="Company name" className="col-span-2"><Input value={co.name} onChange={(e) => setCo({ ...co, name: e.target.value })} /></Field>
              <Field label="GSTIN (optional)" hint={co.gstin ? `${db.company.stateCode} — ${STATE_CODES[db.company.stateCode] ?? '—'} · PAN ${db.company.pan || '—'}` : 'Blank = not GST-registered (sales use a Bill of Supply, no GST)'}><Input className="font-mono" maxLength={15} value={co.gstin} onChange={(e) => setCo({ ...co, gstin: e.target.value.toUpperCase().replace(/\s/g, '') })} /></Field>
              {co.gstin ? <Field label="Billing counter"><Input value={db.company.counter} disabled /></Field> : (
                <Field label="State"><Select value={co.stateCode} onChange={(e) => setCo({ ...co, stateCode: e.target.value })}><option value="">Select…</option>{Object.entries(STATE_CODES).sort((x, y) => x[1].localeCompare(y[1])).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              )}
              <Field label="Address" className="col-span-2"><Input value={co.address} onChange={(e) => setCo({ ...co, address: e.target.value })} /></Field>
              <Field label="Plant"><Input value={co.plant} onChange={(e) => setCo({ ...co, plant: e.target.value })} /></Field>
              <Field label="Warehouse"><Input value={co.warehouse} onChange={(e) => setCo({ ...co, warehouse: e.target.value })} /></Field>
              <Button className="col-span-2 w-fit" onClick={() => act((c) => E.updateCompany(c, co), 'Company details saved')}>Save company</Button>
            </div>
          ) : (
            <div className="p-5"><KV items={[['Name', db.company.name], ['GSTIN', db.company.gstin ? <span className="font-mono">{db.company.gstin}</span> : 'Not GST-registered'], ['State', `${db.company.stateCode} — ${STATE_CODES[db.company.stateCode]}`], ['PAN', db.company.pan || '—'], ['Plant', db.company.plant], ['Warehouse', db.company.warehouse], ['Billing counter', db.company.counter], ['Address', db.company.address]]} /></div>
          )}
        </Card>
        <Card>
          <CardHeader title="Approvals & controls" subtitle="Thresholds used by the approval engine" />
          <div className="grid grid-cols-2 gap-4 p-5">
            <Field label="PO approval above ₹"><Input disabled={!manage} value={f.poApprovalLimit} onChange={num('poApprovalLimit')} /></Field>
            <Field label="PR auto-approve up to ₹"><Input disabled={!manage} value={f.prAutoApproveLimit} onChange={num('prAutoApproveLimit')} /></Field>
            <Field label="Rate anomaly flag above 90-day avg by %"><Input disabled={!manage} value={f.rateAnomalyPct} onChange={num('rateAnomalyPct')} /></Field>
            <Field label="Over-receipt tolerance %"><Input disabled={!manage} value={f.overReceiptTolerancePct} onChange={num('overReceiptTolerancePct')} /></Field>
            <Field label="Period locked through" hint="Postings dated on or before this date are rejected"><Input type="date" disabled={!manage} value={f.lockedThrough} onChange={(e) => setF({ ...f, lockedThrough: e.target.value })} /></Field>
            <div className="text-sm"><p className="mb-1.5 font-medium text-slate-700">Discount limits by role</p>{Object.entries(s.discountLimitPct).map(([r, v]) => <p key={r} className="text-slate-600">{ROLE_LABEL[r as keyof typeof ROLE_LABEL]}: {v}%</p>)}</div>
            {manage && <Button className="col-span-2 w-fit" onClick={() => act((c) => E.updateSettings(c, { ...f, lockedThrough: f.lockedThrough || null }), 'Settings saved')}>Save settings</Button>}
          </div>
        </Card>
      </div>

      <UsersCard />

      {isSuper && (
        <Card className="border-red-200 p-5">
          <h3 className="font-semibold text-slate-900">Data stored in this browser</h3>
          <p className="mt-1 text-sm text-slate-600">There's no server yet, so all records and accounts live in this browser only. Only a Super Admin sees these options.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="danger" onClick={() => setConfirm('erase')}>Erase everything (including all users)</Button>
            <Button variant="secondary" onClick={() => setConfirm('sample')}>Load sample data</Button>
          </div>
        </Card>
      )}
      <Modal open={!!confirm} onClose={() => { setConfirm(null); setTyped(''); }} title={confirm === 'erase' ? 'Erase everything?' : 'Load sample data?'}
        footer={<><Button variant="secondary" onClick={() => { setConfirm(null); setTyped(''); }}>Cancel</Button>
          <Button variant="danger" disabled={confirm === 'erase' && typed !== 'ERASE'} onClick={() => confirm && replaceData(confirm)}>{confirm === 'erase' ? 'Erase everything' : 'Replace with sample data'}</Button></>}>
        {confirm === 'erase' ? (
          <div className="space-y-3 text-sm text-slate-700">
            <p>This deletes <b>every record and every user, including your own Super Admin account</b>: company profile, items, documents, stock, vouchers and the audit ledger. It can't be undone.</p>
            <p>Next you'll see the <b>Create the Super Admin</b> screen, then company setup.</p>
            <Field label='Type ERASE to confirm'><Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></Field>
          </div>
        ) : (
          <p className="text-sm text-slate-700">This replaces all your data and accounts with a fictional sample company and sample staff accounts (password <b>{SAMPLE_PASSWORD}</b>). You'll be signed out.</p>
        )}
      </Modal>
    </div>
  );
}

const ROLES: Role[] = ['super_admin', 'admin', 'manager', 'salesperson', 'counter'];
const ROLE_HELP: Record<Role, string> = {
  super_admin: 'Everything, including compliance rules and erasing data',
  admin: 'Masters, users (up to Admin), GST sign-off, accounts, settings',
  manager: 'Approvals, purchasing, stores, QC, production, shop floor',
  salesperson: 'Own leads, customers and sales orders; no costs or vendors',
  counter: 'Billing counter and shifts only',
};

function UsersCard() {
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const me = useUser();
  const manage = can('settings.manage');
  const blank = { name: '', username: '', role: 'manager' as Role, title: '', password: '', pin: '' };
  const [add, setAdd] = useState<typeof blank | null>(null);
  const [edit, setEdit] = useState<{ id: string; name: string; title: string; pin: string; role: Role } | null>(null);
  const [reset, setReset] = useState<{ id: string; password: string } | null>(null);
  const allowed = ROLES.filter((r) => me.role === 'super_admin' || r !== 'super_admin');

  return (
    <Card>
      <CardHeader title="Users & roles" subtitle={`${db.users.filter((u) => u.active).length} active login(s). Each employee signs in with their own login ID and password.`}
        actions={manage && <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setAdd({ ...blank })}>Add employee</Button>} />
      <Table rowKey={(u) => u.id} rows={db.users} columns={[
        { key: 'n', header: 'Name', render: (u) => <span><span className="font-medium text-slate-900">{u.name}</span>{u.id === me.id && <span className="ml-2 text-xs text-brand-700">(you)</span>}<span className="block text-xs text-slate-500">{u.username}</span></span> },
        { key: 'r', header: 'Role', render: (u) => ROLE_LABEL[u.role] },
        { key: 't', header: 'Title', render: (u) => <span className="text-slate-600">{u.title}</span> },
        { key: 'l', header: 'Last sign-in', render: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : <span className="text-slate-400">Never</span>) },
        { key: 's', header: 'Status', render: (u) => !u.active ? <StatusChip status="Deactivated" tone="grey" /> : u.lockedUntil && new Date(u.lockedUntil) > new Date() ? <StatusChip status="Locked" tone="red" /> : <StatusChip status="Active" tone="green" /> },
        { key: 'a', header: '', align: 'right', render: (u) => manage && (u.role !== 'super_admin' || me.role === 'super_admin') && (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEdit({ id: u.id, name: u.name, title: u.title, pin: u.pin, role: u.role })}>Edit</Button>
            <Button size="sm" variant="ghost" onClick={() => setReset({ id: u.id, password: '' })}>Reset password</Button>
            {u.id !== me.id && <Button size="sm" variant="ghost" onClick={() => act((c) => E.setUserActive(c, u.id, !u.active), `${u.name} ${u.active ? 'deactivated' : 'activated'}`)}>{u.active ? 'Deactivate' : 'Activate'}</Button>}
          </div>
        ) },
      ]} />

      <Modal open={!!add} onClose={() => setAdd(null)} title="Add employee login" footer={<><Button variant="secondary" onClick={() => setAdd(null)}>Cancel</Button>
        <Button onClick={() => { if (add && act((c) => E.createUser(c, add), (u) => `Login created for ${u.name} (${u.username})`, 'Share the login ID and password with them privately.')) setAdd(null); }}>Create login</Button></>}>
        {add && <div className="grid grid-cols-2 gap-3">
          <Field label="Full name" className="col-span-2"><Input autoFocus value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
          <Field label="Login ID"><Input autoComplete="off" value={add.username} onChange={(e) => setAdd({ ...add, username: e.target.value.toLowerCase().replace(/\s/g, '') })} /></Field>
          <Field label="Role"><Select value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value as Role })}>{allowed.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
          <p className="col-span-2 -mt-1 text-sm text-slate-500">{ROLE_HELP[add.role]}</p>
          <Field label="Job title (optional)" className="col-span-2" hint='e.g. "Store keeper" or "Shop-floor operator". These open in simple mode.'><Input value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} /></Field>
          <Field label="Temporary password" hint="At least 8 characters"><Input type="text" autoComplete="new-password" value={add.password} onChange={(e) => setAdd({ ...add, password: e.target.value })} /></Field>
          <Field label="4-digit PIN"><Input inputMode="numeric" maxLength={4} value={add.pin} onChange={(e) => setAdd({ ...add, pin: e.target.value.replace(/\D/g, '') })} /></Field>
        </div>}
      </Modal>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit user" footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button onClick={() => { if (edit && act((c) => E.updateUser(c, edit.id, { name: edit.name, title: edit.title, pin: edit.pin, role: edit.role }), 'User updated')) setEdit(null); }}>Save</Button></>}>
        {edit && <div className="grid grid-cols-2 gap-3">
          <Field label="Full name" className="col-span-2"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Role"><Select value={edit.role} disabled={edit.id === me.id} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })}>{allowed.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
          <Field label="4-digit PIN"><Input inputMode="numeric" maxLength={4} value={edit.pin} onChange={(e) => setEdit({ ...edit, pin: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Job title" className="col-span-2"><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
        </div>}
      </Modal>

      <Modal open={!!reset} onClose={() => setReset(null)} title={`Reset password for ${db.users.find((u) => u.id === reset?.id)?.name ?? ''}`} footer={<><Button variant="secondary" onClick={() => setReset(null)}>Cancel</Button>
        <Button onClick={() => { if (reset && act((c) => E.resetUserPassword(c, reset.id, reset.password), 'Password reset', 'Share the new password with them privately.')) setReset(null); }}>Set password</Button></>}>
        {reset && <Field label="New password" hint="At least 8 characters. This also unlocks the account."><Input type="text" autoComplete="new-password" autoFocus value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} /></Field>}
      </Modal>
    </Card>
  );
}

export function AuditLedger() {
  useTitle('Audit ledger');
  const db = useDb();
  const [result, setResult] = useState<ReturnType<typeof E.verifyAuditChain> | null>(null);
  const [q, setQ] = useState('');
  const [user, setUser] = useState('');
  const rows = [...db.audit].reverse().filter((a) => (!user || a.userId === user) && (!q || `${a.action} ${a.summary}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <PageHeader title="Audit ledger" subtitle="Append-only and hash-chained: each entry stores the previous entry's SHA-256, so any tampering breaks the chain."
        actions={<Button icon={<ShieldCheck className="h-4 w-4" />} onClick={() => setResult(E.verifyAuditChain(db))}>Verify chain</Button>} />
      {result && (result.ok
        ? <Notice tone="good" className="mb-4"><span className="inline-flex items-center gap-1"><CheckCircle2 className="h-4 w-4" /> Chain intact: all {db.audit.length} entries verified.</span></Notice>
        : <Notice tone="bad" className="mb-4"><span className="inline-flex items-center gap-1"><XCircle className="h-4 w-4" /> Chain broken at entry #{result.brokenAt}.</span></Notice>)}
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-slate-100 px-4 py-3">
          <Input className="max-w-xs" placeholder="Search action or summary" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="w-56" value={user} onChange={(e) => setUser(e.target.value)} aria-label="User"><option value="">All users</option>{db.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        </div>
        <Table rowKey={(a) => String(a.seq)} rows={rows.slice(0, 300)} columns={[
          { key: 's', header: '#', render: (a) => <span className="text-slate-400">{a.seq}</span> },
          { key: 'w', header: 'When', render: (a) => fmtDateTime(a.at) },
          { key: 'u', header: 'User', render: (a) => E.userName(db, a.userId) },
          { key: 'a', header: 'Action', render: (a) => <span className="font-mono text-xs">{a.action}</span> },
          { key: 'd', header: 'Summary', render: (a) => a.summary },
          { key: 'h', header: 'Hash', render: (a) => <span className="font-mono text-xs text-slate-400" title={`prev ${a.prevHash}`}>{a.hash.slice(0, 12)}…</span> },
        ]} />
      </Card>
    </div>
  );
}

export function EventOutbox() {
  useTitle('Event outbox');
  const db = useDb();
  const [type, setType] = useState('');
  const types = [...new Set(db.outbox.map((e) => e.type))].sort();
  const rows = [...db.outbox].reverse().filter((e) => !type || e.type === type);
  return (
    <div>
      <PageHeader title="Event outbox" subtitle="Every state change writes its domain event in the same transaction as the change." />
      <Notice tone="warn" className="mb-4">No message broker is connected. Events are recorded and processed locally; RabbitMQ, retries and the dead-letter queue arrive with the API server.</Notice>
      <Card>
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <Select className="w-64" value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type"><option value="">All event types</option>{types.map((t) => <option key={t}>{t}</option>)}</Select>
          <span className="text-sm text-slate-500">{rows.length} events · {db.outbox.filter((e) => e.type === 'anomaly.detected').length} anomalies</span>
        </div>
        <Table rowKey={(e) => e.id} rows={rows.slice(0, 300)} columns={[
          { key: 'w', header: 'When', render: (e) => fmtDateTime(e.at) },
          { key: 't', header: 'Event', render: (e) => <span className={e.type === 'anomaly.detected' ? 'font-mono text-xs font-semibold text-amber-700' : 'font-mono text-xs'}>{e.type}</span> },
          { key: 'a', header: 'Aggregate', render: (e) => e.aggregate },
          { key: 'p', header: 'Payload', render: (e) => <span className="font-mono text-xs text-slate-600">{JSON.stringify(e.payload)}</span> },
          { key: 'c', header: 'Consumers', render: (e) => e.consumers.join(', ') || '—' },
          { key: 's', header: 'Status', render: (e) => <StatusChip status={e.status} tone="green" /> },
        ]} />
      </Card>
      <p className="mt-3 text-sm text-slate-500">Approval threshold for POs: {inr(db.settings.poApprovalLimit, { decimals: 0 })}.</p>
    </div>
  );
}
