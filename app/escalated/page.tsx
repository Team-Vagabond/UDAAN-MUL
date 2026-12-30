'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Button } from '@/components/ui';
import { RecessionLoader } from '@/components/marks';
import { CASE_STATUS, causeText, statusColor } from '@/lib/case-text';

const fdate = (s?: string) =>
  s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

export default function CasesPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setItems((await api('/api/escalations')).escalations);
    setLoaded(true);
  }, []);
  const running = items.some((e) => ['queued', 'investigating'].includes(e.status));
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [running, load]);

  return (
    <div className="mx-auto max-w-[820px] px-5 py-8">
      <h1 className="h-display">Cases</h1>
      <p className="lede mt-2">Springs that have fallen well below their usual flow (simulated). The agent looks for a cause; a person decides.</p>

      <div className="mt-8">
        {!loaded && <div className="py-16"><RecessionLoader label="loading cases" /></div>}

        {loaded && items.length === 0 && (
          <div className="py-12">
            <p className="h-sub">No springs under investigation.</p>
            <Button href="/signals" className="mt-4">Open the watch log</Button>
          </div>
        )}

        {items.map((e) => (
          <Link key={e.id} href={`/escalated/${e.id}`} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 border-t border-[var(--rule)] py-5 hover:bg-[var(--sheet)]">
            <div className="min-w-0">
              <h2 className="h-sub">{e.sensor?.name ?? e.sensor_id}</h2>
              {e.primary_cause && <p className="mt-1">{causeText(e.primary_cause)}</p>}
              {e.status === 'error' && <p className="mt-1 text-[var(--alert)]">{e.error}</p>}
              <p className="text-[0.86rem] text-[var(--ink-3)]">Opened {fdate(e.created_at)}</p>
            </div>
            <strong style={{ color: statusColor(e.status) }}>{CASE_STATUS[e.status] ?? e.status}</strong>
          </Link>
        ))}
      </div>
    </div>
  );
}
