'use client';
import { use, useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { BarChart, Bar, XAxis, YAxis, Cell, ResponsiveContainer, Tooltip, ReferenceLine } from 'recharts';
import { adminApi, api } from '@/lib/api';
import { Ledger, Button, LazyMount } from '@/components/ui';
import { RecessionLoader } from '@/components/marks';
import { CASE_STATUS, causeText, statusColor } from '@/lib/case-text';
import { CompareSlider } from '@/components/CompareSlider';
import { AgentTranscript } from '@/components/AgentTranscript';
import { HumanGate, Outbox } from '@/components/HumanGate';
import { FIELD_NOTES } from '@/lib/synthetic';
import { FlowHistory } from '@/components/FlowHistory';

const RechargeMap = dynamic(() => import('@/components/RechargeMap').then((m) => m.RechargeMap), {
  ssr: false,
  loading: () => (
    <div className="h-[420px] grid place-items-center rounded-xl border border-[var(--paper-line)] bg-[var(--paper-2)]">
      <span className="eyebrow">catchment map</span>
    </div>
  ),
});

const fdate = (s?: string) =>
  s ? new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const signed = (n?: number | null, unit = '') => (n == null ? '—' : `${n > 0 ? '+' : ''}${n}${unit}`);

const RUNNING = ['queued', 'investigating'];

export default function Dossier({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => setD(await api(`/api/escalations/${id}`)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (RUNNING.includes(d?.escalation?.status)) {
      const t = setInterval(load, 4000);
      return () => clearInterval(t);
    }
  }, [d?.escalation?.status, load]);

  async function analyze(degraded = false) {
    setBusy(true);
    setActionError('');
    await adminApi(`/api/escalations/${id}/analyze${degraded ? '?degraded=1' : ''}`, { method: 'POST' }).catch((e) => setActionError(e.message));
    await load();
    setBusy(false);
  }

  if (!d) {
    return (
      <div className="min-h-[70vh] grid place-items-center">
        <RecessionLoader label="opening the case file" />
      </div>
    );
  }
  if (d.error) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-16 text-center">
        <p className="display-m text-[var(--clay-bright)]">That case file could not be opened.</p>
        <p className="text-[var(--text-3)] mt-2 text-sm">{d.error}</p>
        <Link href="/escalated" className="inline-block mt-6 text-sm text-[var(--water-bright)]">← Back to cases</Link>
      </div>
    );
  }

  const { escalation: e, sensor, signal, flow } = d;
  const disp = e.dispatch ?? {};
  const v = e.verdict ?? {};
  const rech = e.recharge;
  const sat = e.satellite;
  const rain = e.rainfall;
  const ranked = (disp.ranked_causes?.length ? disp.ranked_causes : v.ranked_causes) ?? [];
  const hasReport = !!(disp.primary_cause || v.primary_cause);
  const gatePending = e.gate_status === 'pending';
  const totalTokens = (e.tokens_prompt ?? 0) + (e.tokens_completion ?? 0);

  const causes = ranked as any[];
  const droughtOut = disp.drought_explains === 'no';
  const isDrought = (c: any) => /drought|rainfall/i.test(c.cause);
  const open = droughtOut ? causes.filter((c) => !isDrought(c)) : causes;
  const ruledOut = droughtOut ? causes.filter(isDrought) : [];
  const actions = disp.recommended_actions?.length ? disp.recommended_actions : v.suggestions ?? [];
  const checks = (e.trace ?? []).filter((s: any) => s.kind === 'tool');
  const deficit = e.factors?.anomaly_pct ?? signal?.metrics?.anomaly_pct ?? flow?.deficit_pct;
  const uncertainty = disp.uncertainty || v.uncertainty;
  const cause = disp.primary_cause || v.primary_cause;

  const causeList = (list: any[], ruled = false) => (
    <ul className="mt-2">
      {list.map((c, i) => (
        <li key={i} className="border-t border-[var(--rule)] py-4">
          <h3 className="h-sub">{c.cause}</h3>
          <p className="text-[0.86rem] text-[var(--ink-3)]">{ruled ? 'Confidence recorded by the agent' : 'Confidence'}: {c.confidence}</p>
          <div className="mt-2 grid sm:grid-cols-2 gap-x-8 gap-y-3 text-[0.95rem]">
            <BalanceCol title="Supports" items={c.evidence} />
            <BalanceCol title="Weighs against" items={c.counter_evidence} />
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="mx-auto max-w-[820px] px-5 py-8 pb-24 space-y-10 sm:space-y-12">
      {/* what and how bad */}
      <header>
        <Link href="/escalated" className="inline-block py-2 text-[var(--water)] underline">All cases</Link>
        <h1 className="h-display mt-1">{sensor?.name}</h1>
        {deficit != null && (
          <p className="lede mt-2">
            Flow is {Math.abs(Math.round(deficit))}% {deficit < 0 ? 'below' : 'above'} its usual level for this time of year (simulated).
          </p>
        )}
        <p className="mt-1 text-[0.86rem] text-[var(--ink-3)]">{sensor?.village}, {sensor?.elevation_m} m</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <strong className="text-[1.1rem]" style={{ color: statusColor(e.status) }}>{CASE_STATUS[e.status] ?? e.status}</strong>
          {gatePending && hasReport && <a href="#decision" className="underline text-[var(--water)]">Go to the decision</a>}
          {!RUNNING.includes(e.status) && !gatePending && (
            <Button onClick={() => analyze(false)} disabled={busy}>{busy ? 'Running…' : hasReport ? 'Re-investigate' : 'Investigate'}</Button>
          )}
        </div>
        {actionError && <p role="alert" className="mt-3 text-[var(--alert)]">{actionError}</p>}
        {signal && !hasReport && <p className="mt-4 measure">{signal.headline}</p>}
      </header>

      {RUNNING.includes(e.status) && (
        <div className="text-center py-8">
          <RecessionLoader label="The agent is investigating" />
          <p className="mt-5 text-[var(--ink-2)]">It gathers evidence, then stops for a person to decide. This usually takes under two minutes.</p>
        </div>
      )}
      {e.status === 'error' && <p className="text-[var(--alert)]">Investigation could not finish: {e.error}</p>}

      {/* the finding first */}
      {hasReport && (
        <section>
          <h2 className="h-title">{causeText(cause)}</h2>
          <p className="mt-3 measure leading-[1.7]">{disp.explanation || v.explanation}</p>
          {disp.drought_explains && (
            <div className="mt-6">
              <h3 className="h-sub">Is it drought?</h3>
              <p className="mt-1 text-[1.1rem] font-semibold">
                {({ main: 'Yes, mainly.', partly: 'Partly.', no: 'No. Look for another cause.', unclear: 'Not clear yet.' } as Record<string, string>)[disp.drought_explains] ?? disp.drought_explains}
              </p>
              {disp.climate && (
                <p className="text-[0.86rem] text-[var(--ink-3)] measure">
                  Rainfall rules on {disp.climate.asOf}: {disp.climate.level}, {disp.climate.climatePoints} of 8 points. The answer above is the agent&apos;s; the rules are fixed arithmetic.
                </p>
              )}
            </div>
          )}
          {(disp.implicated_zone || v.implicated_zone) && (
            <p className="mt-5 measure text-[var(--ink-2)]"><strong className="font-semibold text-[var(--ink)]">Where to look:</strong> {disp.implicated_zone || v.implicated_zone}</p>
          )}
        </section>
      )}

      {/* what the agent did, in one glance */}
      {(e.trace?.length ?? 0) > 0 && (
        <section>
          <h2 className="h-title">What the agent checked</h2>
          <dl className="mt-3">
            {checks.map((s: any, i: number) => (
              <div key={i} className="grid sm:grid-cols-[140px_1fr] gap-x-4 border-t border-[var(--rule)] py-2.5">
                <dt className="font-semibold">{CHECK_NAME[s.tool] ?? s.tool}</dt>
                <dd className={s.error ? 'text-[var(--alert)]' : 'text-[var(--ink-2)]'}>{s.error ? `Failed: ${s.error}` : s.result}</dd>
              </div>
            ))}
          </dl>
          <AgentTranscript trace={e.trace ?? []} downloadHref={`/api/escalations/${id}/trace`} />
        </section>
      )}

      {hasReport && (
        <>
          {flow?.series?.length > 3 && (
            <section>
              <h2 className="h-title">Spring flow (simulated)</h2>
              <FlowHistory flow={flow} metrics={e.factors ?? signal?.metrics} sensorName={sensor?.name} />
            </section>
          )}

          <section>
            <h2 className="h-title">Where the water comes from</h2>
            {rech?.polygon ? (
              <>
                <p className="mt-2 text-[var(--ink-2)] measure">The ground uphill that most likely feeds the spring, traced across a live elevation model.</p>
                <div className="mt-4">
                  <LazyMount minHeight={420} placeholder={<div className="h-[420px] grid place-items-center bg-[var(--paper-2)]">catchment map</div>}>
                    <RechargeMap polygon={rech.polygon} spring={{ lat: sensor.lat, lng: sensor.lng, name: sensor.name }} springSnapped={rech.spring_snapped} aoi={rech.aoi} />
                  </LazyMount>
                </div>
                <details>
                  <summary>Figures</summary>
                  <Ledger className="max-w-sm" rows={[
                    ['catchment area', `${Number(rech.area_km2).toFixed(2)} km²`],
                    ['elevation range', `${rech.elev_min_m} to ${rech.elev_max_m} m`],
                    ['lowest point of the traced catchment', `${rech.elev_spring_m} m`],
                  ]} />
                </details>
              </>
            ) : (
              <Skipped reason="The catchment trace did not run: the elevation model was unreachable." />
            )}
          </section>

          <section>
            <h2 className="h-title">What changed on the ground</h2>
            {sat && !sat.unavailable ? (
              <>
                <p className="mt-2 text-[var(--ink-2)] measure">{sat.interpretation}</p>
                <div className="mt-4">
                  <SatellitePictures id={id} sat={sat} />
                </div>
                <p className="mt-3">Plant cover <strong>{signed(sat.ndvi_change_pct, '%')}</strong> (NDVI). Built-up or bare ground <strong>{signed(sat.builtup_change_pp, ' points')}</strong> (NDBI).</p>
              </>
            ) : (
              <Skipped reason={sat?.interpretation || 'No usable Sentinel-2 scene was available for this run.'} />
            )}
          </section>

          <section>
            <h2 className="h-title">Rain over 25 years</h2>
            {rain ? (
              <>
                <p className="mt-2 text-[var(--ink-2)] measure">{rain.summary}{rain.stale ? ` ${rain.staleness_note}` : ''}</p>
                {rain.yearly && <div className="mt-4"><RainChart rain={rain} /></div>}
                <details>
                  <summary>Figures</summary>
                  <Ledger className="max-w-sm" rows={[
                    ['annual normal', `${rain.annual_normal_mm} mm`],
                    ['last 12 months', `${rain.last12_mm} mm`],
                    ['anomaly', signed(rain.anomaly_pct, '%')],
                    ['monsoon anomaly', signed(rain.monsoon_anomaly_pct, '%')],
                    ['longest dry spell', `${rain.dry_spell_days} days`],
                    ['source', `ERA5-Land${rain.stale ? ', 4 days old' : ''}`],
                  ]} />
                </details>
              </>
            ) : (
              <Skipped reason="Rainfall data did not load for this run." />
            )}
          </section>

          {open.length > 0 && (
            <section>
              <h2 className="h-title">Possible causes</h2>
              {causeList(open)}
              {ruledOut.length > 0 && (
                <div className="mt-4">
                  <h3 className="h-sub text-[var(--ink-3)]">Looked at and ruled out</h3>
                  {causeList(ruledOut, true)}
                </div>
              )}
            </section>
          )}

          {actions.length > 0 && (
            <section>
              <h2 className="h-title">What to do next</h2>
              <ul className="mt-3">
                {actions.map((s: any, i: number) => (
                  <li key={i} className="border-t border-[var(--rule)] py-3">
                    <span className="font-semibold">{s.action}</span>
                    <span className="block text-[var(--ink-2)]">{s.why}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="h-title">What is still uncertain</h2>
            {uncertainty && <p className="mt-2 measure">{uncertainty}</p>}
            <p className="mt-2 measure text-[var(--ink-2)]">
              An evidence-based hypothesis, not proof. Satellite, elevation and rainfall are live; flow readings are simulated for this prototype.
              {FIELD_NOTES[e.sensor_id] && ' The ward office report used in this case is also simulated.'}
            </p>
          </section>

          {/* the decision, after the reader has read the case */}
          <div id="decision" className="scroll-mt-20">
            {gatePending && (
              <>
                <HumanGate escalationId={id} action={e.gate_action} onDone={load} />
                <Button className="mt-3" onClick={() => analyze(false)} disabled={busy}>{busy ? 'Running…' : 'Re-investigate'}</Button>
              </>
            )}
            {e.status === 'dispatched' && <Outbox caseRef={disp.case_ref} />}
            {e.status === 'rejected' && <p className="text-[var(--alert)]">Rejected by {e.decided_by}. Nothing was filed. Re-investigate to try again.</p>}
          </div>

          {e.steps > 0 && (
            <details>
              <summary>Run details</summary>
              <Ledger className="max-w-md mt-2" rows={[
                ['steps', e.steps],
                ['tool failures recovered', e.tool_failures],
                ['tokens', totalTokens.toLocaleString()],
                ['cost', e.cost_npr == null ? 'cost unknown' : `NPR ${Number(e.cost_npr).toFixed(2)}`],
                ['model', (e.models_used ?? []).join(', ')],
                ['case reference', disp.case_ref ?? sensor?.id],
                ...(e.degraded ? [['degraded run', 'yes'] as [string, string]] : []),
              ]} />
            </details>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- small pieces ---------- */

const CHECK_NAME: Record<string, string> = {
  check_sensor: 'Sensor',
  check_flow_history: 'Flow history',
  check_rainfall: 'Rainfall',
  map_recharge_area: 'Catchment',
  compare_satellite: 'Satellite',
};

/** Before and after, with the newest picture on the left. */
function SatellitePictures({ id, sat }: { id: string; sat: any }) {
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading');
  const past = `/sat/${id}/past.png`;
  const recent = `/sat/${id}/recent.png`;

  useEffect(() => {
    let alive = true;
    const load = (src: string) => new Promise<void>((ok, fail) => {
      const img = new Image();
      img.onload = () => ok();
      img.onerror = () => fail();
      img.src = src;
    });
    Promise.all([load(past), load(recent)])
      .then(() => alive && setState('ready'))
      .catch(() => alive && setState('none'));
    return () => { alive = false; };
  }, [past, recent]);

  if (state === 'loading') return <p className="text-[var(--ink-3)]">Getting the satellite pictures. This can take half a minute.</p>;
  if (state === 'none') return <p className="text-[var(--ink-3)]">No clear satellite picture could be fetched for this area.</p>;
  return (
    <>
      <CompareSlider
        // `before` is the left side of the slider
        before={recent}
        after={past}
        beforeLabel={`${sat.past_period} — before`}
        afterLabel={`${sat.recent_period} — now`}
      />
    </>
  );
}

function Skipped({ reason }: { reason: string }) {
  return <p className="mt-2 text-[var(--ink-3)] measure">Not available. {reason} The agent proceeded on the evidence it had and lowered its confidence accordingly.</p>;
}

function BalanceCol({ title, items }: { title: string; items?: string[] }) {
  return (
    <div>
      <p className="font-semibold">{title}</p>
      {items?.length ? (
        <ul className="list-disc pl-5 space-y-1 text-[var(--ink-2)]">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      ) : (
        <p className="text-[var(--ink-3)]">Nothing recorded.</p>
      )}
    </div>
  );
}

function RainChart({ rain }: { rain: any }) {
  const data = rain.yearly as { year: number; mm: number }[];
  const normal = rain.annual_normal_mm;
  const lastYear = data.length ? data[data.length - 1].year : 0;
  return (
    <ResponsiveContainer width="100%" height={170}>
      <BarChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: -18 }} barCategoryGap="22%">
        <XAxis dataKey="year" stroke="var(--paper-ink-3)" tick={{ fontSize: 10, fontFamily: 'var(--font-mono)' }} tickLine={false} axisLine={{ stroke: 'var(--paper-line)' }} interval={3} />
        <YAxis stroke="var(--paper-ink-3)" tick={{ fontSize: 9, fontFamily: 'var(--font-mono)' }} tickLine={false} axisLine={false} width={44} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={{ background: 'var(--paper)', border: '1px solid var(--paper-line)', borderRadius: 8, fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--paper-ink)' }} formatter={(x: any) => [`${x} mm`, 'rainfall']} />
        <ReferenceLine y={normal} stroke="var(--ochre)" strokeDasharray="3 4" strokeWidth={1.25} />
        <Bar dataKey="mm" radius={[2, 2, 0, 0]} isAnimationActive>
          {data.map((row, i) => (
            <Cell key={i} fill={row.year === lastYear ? 'var(--water-deep)' : row.mm < normal * 0.9 ? 'var(--clay)' : 'var(--paper-ink-3)'} fillOpacity={row.year === lastYear ? 1 : row.mm < normal * 0.9 ? 0.75 : 0.5} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
