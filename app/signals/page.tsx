'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { adminApi, api } from '@/lib/api';
import { Button, Sparkline } from '@/components/ui';
import { flowLine } from '@/lib/sensor-status';

const ftime = (s?: string) =>
  s ? new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
const fday = (s?: string) => (s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '');

const DECISION: Record<string, string> = { escalated: 'Case opened', warned: 'SMS sent', watching: 'Watching', normal: 'No action' };

export default function WatchLog() {
  const [signals, setSignals] = useState<any[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [series, setSeries] = useState<Record<string, number[]>>({});
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<{ text: string; pct: number } | null>(null);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    setSignals((await api('/api/signals')).signals);
    loaded.current = true;
  }, []);
  useEffect(() => { load(); }, [load]);

  async function expand(s: any) {
    setOpen(open === s.id ? null : s.id);
    if (!series[s.sensor_id]) {
      try {
        const d = await api(`/api/sensors/${s.sensor_id}`);
        // full record, lightly downsampled — the multi-year trend, not a 26-week window
        const all: number[] = d.readings.map((r: any) => r.flow_lpm);
        const step = Math.max(1, Math.floor(all.length / 80));
        setSeries((p) => ({ ...p, [s.sensor_id]: all.filter((_, i) => i % step === 0) }));
      } catch { /* ignore */ }
    }
  }

  async function scan() {
    setBusy(true);
    setPhase({ text: 'Checking every spring against its own usual flow.', pct: 15 });
    // /api/cron is the scheduled entry point — nobody presses a button in production.
    // Here we call it with trigger=manual so the whole autonomous chain runs for the demo.
    let failure = '';
    const p = adminApi('/api/cron?trigger=manual', { method: 'POST' });
    const tick = setInterval(() => setPhase((x) => (x && x.pct < 92 ? { ...x, pct: x.pct + 4 } : x)), 3500);
    setPhase({ text: 'Looking into any spring that has fallen. It stops for a person to decide.', pct: 35 });
    const r = await p.catch((e) => { failure = e.message; return null; });
    clearInterval(tick);
    await load();
    setPhase({ text: failure ? `Sweep failed. ${failure}` : r?.summary ?? 'Watch cycle complete.', pct: 100 });
    setTimeout(() => setPhase(null), failure ? 8000 : 3500);
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-[820px] px-5 py-8">
      <header className="flex items-end justify-between gap-6 flex-wrap">
        <div>
          <h1 className="h-display">Watch log</h1>
          <p className="lede mt-2">Which springs have less water than usual, and what Mul did about each. Flow readings are simulated.</p>
        </div>
        <div>
          <Button variant="primary" onClick={scan} disabled={busy}>{busy ? 'Checking…' : 'Run a check now'}</Button>
          <p className="mt-1 text-[0.86rem] text-[var(--ink-3)]">In real use this would run on a schedule.</p>
        </div>
      </header>

      {phase && (
        <div className="surface px-4 py-3 mt-6">
          <p role="status">{phase.text}</p>
          <div className="mt-2 h-[3px] bg-[var(--paper-3)] overflow-hidden">
            <div className="h-full bg-[var(--water)] transition-[width] duration-500" style={{ width: `${phase.pct}%` }} />
          </div>
        </div>
      )}

      <div className="mt-8">
        {loaded.current && signals.length === 0 && !busy && <p className="text-[var(--ink-3)] py-8">No readings yet. Run a check.</p>}

        {signals.map((s, i) => {
          const isOpen = open === s.id;
          const newDay = i === 0 || fday(signals[i - 1].detected_at) !== fday(s.detected_at);
          return (
            <div key={s.id}>
              {newDay && <h2 className="h-sub mt-8 mb-2">{fday(s.detected_at)}</h2>}
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => expand(s)}
                className="w-full text-left grid grid-cols-[1fr_auto] sm:grid-cols-[1.2fr_1.4fr_auto] gap-x-4 items-baseline border-t border-[var(--rule)] py-3 hover:bg-[var(--sheet)]"
              >
                <span className="font-semibold">{s.sensor_name}</span>
                <span className="max-sm:order-3 max-sm:col-span-2 text-[var(--ink-2)]">{s.kind === 'inactive' ? 'Sensor not reporting' : flowLine(s.metrics?.anomaly_pct) ?? s.headline}</span>
                <span className={s.decision === 'escalated' ? 'font-semibold text-[var(--alert)]' : 'text-[var(--ink-3)]'}>{DECISION[s.decision] ?? s.decision}</span>
              </button>

              {isOpen && (
                <div className="pb-5">
                  <p className="text-[0.86rem] text-[var(--ink-3)]">{ftime(s.detected_at)}</p>
                  <p className="mt-1">{s.headline}</p>
                  {s.agent_reasoning && <p className="mt-2 text-[var(--ink-2)] measure">{s.agent_reasoning}</p>}
                  {s.metrics?.sms?.body && <p className="mt-2 surface px-4 py-3 measure">SMS: {s.metrics.sms.body}</p>}
                  <div className="mt-3 flex items-end gap-6 flex-wrap">
                    {series[s.sensor_id]?.length > 1 && (
                      <div>
                        <p className="text-[0.86rem] text-[var(--ink-3)]">Flow, full record (simulated)</p>
                        <Sparkline data={series[s.sensor_id]} width={200} height={38} stroke={s.decision === 'escalated' ? 'var(--alert)' : 'var(--water)'} />
                      </div>
                    )}
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1.5 text-[0.95rem]">
                      {Object.entries(s.metrics ?? {}).filter(([k]) => k !== 'sms' && k !== 'reading_ts').map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-[var(--ink-3)] text-[0.86rem]">{k.replace(/_/g, ' ')}</dt>
                          <dd className="tnum">{String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.86rem]">
                    {s.model && <span className="text-[var(--ink-3)]">{s.model}</span>}
                    {s.escalation && <Link href={`/escalated/${s.escalation.id}`} className="underline text-[var(--water)] text-[1rem]">Open the case file</Link>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
