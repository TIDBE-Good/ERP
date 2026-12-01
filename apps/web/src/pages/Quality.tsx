import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { D } from '@erp/gst-rules';
import { useAction, useCan, useDb } from '@/store/store';
import * as E from '@/domain/engine';
import { Button, Card, CardHeader, EmptyState, Input, PageHeader, StatusChip, Table } from '@/components/ui';
import { useTitle } from '@/components/Layout';
import { fmtDate, qty, timeAgo } from '@/lib/format';

export default function Quality() {
  useTitle('QC queue');
  const db = useDb();
  const can = useCan();
  const act = useAction();
  const queue = db.grns.filter((g) => g.status === 'QC pending');
  const done = [...db.grns].reverse().filter((g) => g.status !== 'QC pending');
  const [dec, setDec] = useState<Record<string, { accepted: string; rejected: string }[]>>({});

  return (
    <div>
      <PageHeader title="Quality check" subtitle="Incoming inspection · accepted stock moves from QC hold to the main store and posts to inventory" />
      {queue.length === 0 ? <Card><EmptyState title="Nothing waiting for inspection" body="Goods receipts land here until QC decides." /></Card> : (
        <div className="space-y-4">
          {queue.map((g) => {
            const d = dec[g.id] ?? g.lines.map((l) => ({ accepted: l.qty, rejected: '0' }));
            const set = (i: number, patch: Partial<{ accepted: string; rejected: string }>) => setDec({ ...dec, [g.id]: d.map((x, j) => j === i ? { ...x, ...patch } : x) });
            return (
              <Card key={g.id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="font-semibold text-slate-900">{g.no} · {E.findParty(db, g.vendorId)?.name}</p>
                    <p className="text-sm text-slate-500">Against <Link className="text-brand-700" to={`/app/buy/orders/${g.poId}`}>{db.pos.find((p) => p.id === g.poId)?.no}</Link> · received {timeAgo(g.createdAt)} by {E.userName(db, g.createdBy)}</p></div>
                  <StatusChip status="QC pending" />
                </div>
                <div className="mt-4 space-y-3">
                  {g.lines.map((l, i) => {
                    const it = E.findItem(db, l.itemId)!;
                    const ok = D(d[i].accepted || 0).plus(d[i].rejected || 0).equals(l.qty);
                    return (
                      <div key={l.itemId} className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3">
                        <div className="min-w-[200px] flex-1"><p className="font-medium">{it.name}</p><p className="text-sm text-slate-500">Received {qty(l.qty, it.uom)}{l.lot ? ` · lot ${l.lot}` : ''}</p></div>
                        <label className="text-sm">Accepted<Input className="mt-1 w-28" inputMode="decimal" value={d[i].accepted} onChange={(e) => { const a = e.target.value.replace(/[^0-9.]/g, ''); set(i, { accepted: a, rejected: D(l.qty).minus(a || 0).gte(0) ? D(l.qty).minus(a || 0).toString() : '0' }); }} /></label>
                        <label className="text-sm">Rejected<Input className="mt-1 w-28" inputMode="decimal" value={d[i].rejected} onChange={(e) => { const r = e.target.value.replace(/[^0-9.]/g, ''); set(i, { rejected: r, accepted: D(l.qty).minus(r || 0).gte(0) ? D(l.qty).minus(r || 0).toString() : '0' }); }} /></label>
                        {!ok && <p className="w-full text-sm text-red-600">Accepted + rejected must equal {l.qty}.</p>}
                      </div>
                    );
                  })}
                </div>
                {can('qc.decide') && <div className="mt-4 flex gap-2">
                  <Button variant="success" icon={<Check className="h-4 w-4" />} onClick={() => act((c) => E.decideQC(c, g.id, d), 'QC decision posted', 'Accepted stock is now available in the main store.')}>Post QC decision</Button>
                  <Button variant="secondary" onClick={() => setDec({ ...dec, [g.id]: g.lines.map((l) => ({ accepted: '0', rejected: l.qty })) })}>Reject all</Button>
                </div>}
              </Card>
            );
          })}
        </div>
      )}
      <Card className="mt-8">
        <CardHeader title="Recent decisions" />
        <Table rowKey={(g) => g.id} rows={done.slice(0, 20)} empty={<p className="px-5 py-4 text-sm text-slate-500">None yet</p>} columns={[
          { key: 'n', header: 'GRN', render: (g) => g.no },
          { key: 'v', header: 'Supplier', render: (g) => E.findParty(db, g.vendorId)?.name },
          { key: 'l', header: 'Accepted / rejected', render: (g) => g.lines.map((l) => `${E.findItem(db, l.itemId)?.name}: ${l.accepted} / ${l.rejected}`).join(', ') },
          { key: 'd', header: 'Received', render: (g) => fmtDate(g.createdAt) },
          { key: 's', header: 'Result', render: (g) => <StatusChip status={g.status} /> },
        ]} />
      </Card>
    </div>
  );
}
