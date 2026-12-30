'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { adminApi, api } from '@/lib/api';
import { Sparkline, Button } from '@/components/ui';
import { RecessionLoader, SpringMark } from '@/components/marks';
import { type MapSensor, statusOf, flowLine, STATUS_COLOR, STATUS_LABEL } from '@/lib/sensor-status';

const SensorMap = dynamic(() => import('@/components/SensorMap').then((m) => m.SensorMap), {
  ssr: false,
  loading: () => (
    <div className="h-full grid place-items-center bg-[var(--paper-2)]">
      <RecessionLoader label="loading basemap" />
    </div>
  ),
});

export default function Home() {
  const [sensors, setSensors] = useState<MapSensor[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seedError, setSeedError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const d = await api('/api/sensors');
    setSensors(d.sensors);
    setLoaded(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function seed() {
    setBusy(true);
    setSeedError('');
    try {
      await adminApi('/api/seed?wipe=1', { method: 'POST' });
      await load();
    } catch (e) {
      setSeedError((e as Error).message);
    }
    setBusy(false);
  }

  async function newReading() {
    setBusy(true);
    setNote('');
    try {
      const { signal } = await adminApi<{ signal: { headline: string; sensor_id: string } }>('/api/demo/reading', { method: 'POST' });
      await load();
      setSelected(signal.sensor_id);
      setNote(signal.headline);
    } catch (e) {
      setNote((e as Error).message);
    }
    setBusy(false);
  }

  async function undo() {
    setBusy(true);
    setNote('');
    try {
      const { removed } = await adminApi<{ removed: number }>('/api/demo/reading', { method: 'DELETE' });
      await load();
      setNote(removed ? `Removed ${removed} demo ${removed === 1 ? 'reading' : 'readings'}. Gokuleshwar is back as it was.` : 'There is nothing to undo.');
    } catch (e) {
      setNote((e as Error).message);
    }
    setBusy(false);
  }

  const investigating = sensors.filter((s) => s.escalation).length;
  const warned = sensors.filter((s) => statusOf(s) === 'warned');

  return (
    <div className="flex flex-col-reverse md:flex-row md:h-[calc(100vh-54px)]">
      {/* ---------------- station register ---------------- */}
      <aside className="w-full md:w-[352px] shrink-0 md:h-full flex flex-col border-b md:border-b-0 md:border-r border-[var(--rule-2)] bg-[var(--paper)]">
        <div className="px-5 pt-6 pb-4">
          <h1 className="h-title">{loaded && sensors.length ? `${sensors.length} springs in Darchula` : 'Springs in Darchula'}</h1>
          <p className="mt-2 text-[var(--ink-2)]">
            {investigating > 0 && `${investigating} ${investigating === 1 ? 'has' : 'have'} an open case. `}Flow is simulated.
          </p>
          <Button variant="primary" size="sm" className="mt-3" onClick={newReading} disabled={busy || !loaded}>
            {busy ? 'Working…' : 'New reading at Gokuleshwar'}
          </Button>
          <button type="button" onClick={undo} disabled={busy || !loaded} className="ml-3 mt-3 underline text-[var(--water)] disabled:opacity-50">
            Undo
          </button>
          <p className="mt-1 text-[0.86rem] text-[var(--ink-3)]">Simulates a drop. Two low readings send an SMS to one test phone.</p>
          {note && <p role="status" className="mt-2 text-[0.95rem]">{note}</p>}
        </div>

        {warned.length > 0 && (
          <div className="px-5 py-3 border-t border-[var(--rule)] bg-[var(--sheet)]">
            <h2 className="h-sub">Warned automatically</h2>
            {warned.map((s) => (
              <button type="button" key={s.id} onClick={() => setSelected(s.id)} className="block w-full text-left mt-1">
                <span className="font-semibold">{s.name}</span>
                <span className="block text-[0.95rem] text-[var(--ink-2)]">{flowLine(s.anomaly_pct)}. SMS sent, no case opened.</span>
              </button>
            ))}
          </div>
        )}

        <div className="border-t border-[var(--rule)]" />

        <div className="flex-1 overflow-y-auto min-h-[200px]">
          {!loaded && <div className="py-16"><RecessionLoader label="" /></div>}
          {loaded && sensors.length === 0 && (
            <div className="p-6 text-center">
              <p className="text-[0.85rem] text-[var(--ink-3)] mb-4">No sources registered yet.</p>
              <Button variant="primary" size="sm" onClick={seed} disabled={busy}>
                {busy ? 'Setting up…' : 'Set up demo network'}
              </Button>
              {seedError && <p role="alert" className="mt-3 text-[0.8rem] text-[var(--alert)]">{seedError}</p>}
            </div>
          )}

          {sensors.map((s) => {
            const st = statusOf(s);
            const isSel = selected === s.id;
            const line = st === 'inactive' ? 'Sensor not reporting' : flowLine(s.anomaly_pct) ?? 'No reading';
            return (
              <button
                type="button"
                key={s.id}
                aria-pressed={isSel}
                onClick={() => setSelected(isSel ? null : s.id)}
                className={`w-full text-left flex gap-3 px-5 py-3 border-b border-[var(--rule)] ${isSel ? 'bg-[var(--paper-3)]' : 'hover:bg-[var(--sheet)]'}`}
              >
                <span aria-hidden className="mt-1.5 w-3 h-3 shrink-0 rotate-[135deg] rounded-[50%_50%_50%_0]" style={{ background: STATUS_COLOR[st] }} />
                <span>
                  <span className="block font-semibold">{s.name}</span>
                  <span className="block text-[0.95rem] text-[var(--ink-2)]">
                    {line}{(st === 'escalated' || st === 'warned' || st === 'watching') && `, ${STATUS_LABEL[st]}`}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* ---------------- map ---------------- */}
      <div className="relative shrink-0 h-[45vh] md:shrink md:flex-1 md:h-auto min-h-[320px]">
        {loaded && sensors.length > 0 && (
          <SensorMap sensors={sensors} selected={selected} onSelect={setSelected} />
        )}
        {loaded && sensors.length === 0 && (
          <div className="h-full grid place-items-center bg-[var(--paper-2)]">
            <div className="text-center">
              <SpringMark className="w-10 h-10 text-[var(--water)] opacity-50 mx-auto" />
              <p className="mt-4 text-[0.9rem] text-[var(--ink-3)]">The map fills in once the network is set up.</p>
            </div>
          </div>
        )}
        <SelectedCard sensor={sensors.find((s) => s.id === selected) ?? null} onClose={() => setSelected(null)} />
      </div>
    </div>
  );
}

function SelectedCard({ sensor: s, onClose }: { sensor: MapSensor | null; onClose: () => void }) {
  if (!s) return null;
  const st = statusOf(s);
  return (
    <div key={s.id} className="absolute left-4 bottom-4 right-4 sm:right-auto sm:w-[344px] z-[500] surface p-4 border border-[var(--rule)]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="h-sub text-[var(--ink)]">{s.name}</h2>
          <p className="font-mono text-[0.7rem] text-[var(--ink-3)] mt-0.5">{s.id} · {s.village}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 -mt-2 -mr-2 text-[var(--ink-3)] hover:text-[var(--ink)] text-xl leading-none">×</button>
      </div>
      {s.spark && s.spark.length > 2 && <Sparkline data={s.spark} width={200} height={34} className="mt-2" stroke="var(--water)" />}
      <dl className="mt-3 text-[0.95rem] space-y-1">
        <Row k="spring">{s.id}</Row>
        <Row k="status">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2" style={{ background: STATUS_COLOR[st] }} />{STATUS_LABEL[st]}</span>
        </Row>
        <Row k="location">{s.lat.toFixed(4)}°N {s.lng.toFixed(4)}°E · {s.elevation_m} m</Row>
        <Row k="flow now">
          {s.current_flow_lpm != null ? `${s.current_flow_lpm.toFixed(2)} L/min` : 'no signal'}
          {s.anomaly_pct != null && <span className={s.anomaly_pct < -8 ? 'text-[var(--alert)]' : 'text-[var(--ink-3)]'}> ({s.anomaly_pct > 0 ? '+' : ''}{s.anomaly_pct}% vs baseline)</span>}
        </Row>
        {s.signal && <Row k="last read">{s.signal.kind} · {s.signal.decision}</Row>}
      </dl>
      {st === 'warned' && s.signal?.metrics?.sms?.body && (
        <p className="mt-3 text-[0.95rem] text-[var(--ink-2)]">SMS: {s.signal.metrics.sms.body}</p>
      )}
      {s.escalation && (
        <Link href={`/escalated/${s.escalation.id}`} className="mt-3 inline-block rounded-[20px] bg-[var(--ink)] text-[var(--paper)] px-5 py-2 font-semibold">
          Open the case file
        </Link>
      )}
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="text-[var(--ink-3)] w-16 shrink-0">{k}</dt>
      <dd className="text-[var(--ink-2)]">{children}</dd>
    </div>
  );
}
