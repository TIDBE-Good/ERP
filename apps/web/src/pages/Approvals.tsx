import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { useAction, useDb, useUser } from '@/store/store';
import * as E from '@/domain/engine';
import { pendingApprovals, type ApprovalItem } from '@/components/selectors';
import { Button, Card, EmptyState, Input, PageHeader, StatusChip } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { inr, timeAgo } from '@/lib/format';

export default function Approvals() {
  useTitle('Approval inbox');
  const db = useDb();
  const user = useUser();
  const act = useAction();
  const all = useMemo(() => pendingApprovals(db, user), [db, user]);
  const mine = all.filter((a) => !a.ownDoc);
  const own = all.filter((a) => a.ownDoc);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const decide = (a: ApprovalItem, approve: boolean) => {
    const note = notes[a.id];
    if (!approve && !note) { act(() => { throw new E.DomainError('Add a short reason before rejecting.'); }); return; }
    act((c) => {
      if (a.kind === 'PR') E.decidePR(c, a.id, approve, note);
      else if (a.kind === 'PO') E.decidePO(c, a.id, approve, note);
      else if (a.kind === 'SO') E.decideSO(c, a.id, approve, note);
      else if (a.kind === 'Shift variance') E.approveShiftVariance(c, a.id);
    }, `${a.kind} ${a.no} ${approve ? 'approved' : 'rejected'}`, approve && a.kind === 'PO' ? 'Next: send it to the vendor from the PO page.' : undefined);
  };

  return (
    <div>
      <PageHeader title="Approval inbox" subtitle={`${mine.length} waiting for you · maker-checker is enforced: you can't approve what you created`} />
      {mine.length === 0 ? <Card><EmptyState title="Inbox zero" body="Nothing is waiting for your approval." /></Card> : (
        <div className="space-y-3">
          {mine.map((a) => (
            <Card key={a.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">{a.kind}</span>
                    <Link to={a.to} className="font-semibold text-slate-900 hover:text-brand-700">{a.no}</Link>
                    <StatusChip status="Pending approval" />
                  </div>
                  <p className="mt-1.5 text-slate-700">{a.title}</p>
                  <p className="mt-1 text-sm text-slate-500">Raised by {E.userName(db, a.createdBy)} · {timeAgo(a.createdAt)}</p>
                  <ul className="mt-2 space-y-0.5 text-sm text-amber-800">{a.reasons.map((r, i) => <li key={i}>• {r}</li>)}</ul>
                </div>
                <div className="text-right">
                  <p className="text-xl font-semibold tabular-nums text-slate-900">{inr(a.amount)}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {a.kind !== 'Shift variance' && <Input placeholder="Comment (required to reject)" className="max-w-sm" value={notes[a.id] ?? ''} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} />}
                <Button variant="success" icon={<Check className="h-4 w-4" />} onClick={() => decide(a, true)}>{a.kind === 'Shift variance' ? 'Sign off variance' : 'Approve'}</Button>
                {a.kind !== 'Shift variance' && <Button variant="secondary" icon={<X className="h-4 w-4" />} onClick={() => decide(a, false)}>Reject</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {own.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Your own documents waiting for someone else</h2>
          <Card>
            <ul className="divide-y divide-slate-100">
              {own.map((a) => (
                <li key={a.id} className="flex justify-between px-5 py-3 text-sm"><Link to={a.to} className="font-medium text-slate-800">{a.kind} {a.no}</Link><span className="text-slate-500">{inr(a.amount)} · another approver needed</span></li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
