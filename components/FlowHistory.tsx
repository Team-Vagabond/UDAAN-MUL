'use client';
import { ComposedChart, Area, XAxis, YAxis, Tooltip, ReferenceLine, ReferenceDot, ResponsiveContainer } from 'recharts';

type Pt = { t: string; flow: number };
export interface Flow {
  series: Pt[];
  current: number;
  normal_now: number;
  deficit_pct: number;
  yoy_pct: number | null;
}
type Metrics = {
  current_lpm?: number;
  seasonal_baseline_lpm?: number;
  anomaly_pct?: number;
  year_on_year_pct?: number;
};

const yr = (t: string) => new Date(t).getFullYear();
const fmtPct = (n: number) => `${n > 0 ? '+' : ''}${n}%`;

/**
 * Weekly flow (simulated) over the record, against the usual flow for this time
 * of year. Headline numbers are the ones the agent was given.
 */
export function FlowHistory({ flow, metrics, sensorName }: { flow: Flow; metrics?: Metrics; sensorName?: string }) {
  const data = flow.series;
  if (!data || data.length < 4) return null;

  const current = metrics?.current_lpm ?? flow.current;
  const normal = metrics?.seasonal_baseline_lpm ?? flow.normal_now;
  const deficit = metrics?.anomaly_pct ?? flow.deficit_pct;
  const yoy = metrics?.year_on_year_pct ?? flow.yoy_pct;
  const last = data[data.length - 1];
  const down = deficit < 0;
  const flowColor = down ? 'var(--alert)' : 'var(--water)';

  const seen = new Set<number>();
  const yearTicks = data.filter((d) => { const y = yr(d.t); if (seen.has(y)) return false; seen.add(y); return true; }).map((d) => d.t);

  return (
    <div>
      <p className="mt-2">{current.toFixed(2)} L/min now. {normal.toFixed(2)} is usual for this time of year.</p>
      <div className="pt-4">
        <ResponsiveContainer width="100%" height={230}>
          <ComposedChart data={data} margin={{ top: 8, right: 18, bottom: 4, left: -14 }}>
            <defs>
              <linearGradient id="flowfill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={flowColor} stopOpacity={0.16} />
                <stop offset="100%" stopColor={flowColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <XAxis dataKey="t" ticks={yearTicks} tickFormatter={(t) => String(yr(t))} stroke="var(--ink-3)" tick={{ fontSize: 10, fontFamily: 'var(--font-mono)' }} tickLine={false} axisLine={{ stroke: 'var(--rule-2)' }} minTickGap={20} />
            <YAxis stroke="var(--ink-3)" tick={{ fontSize: 9, fontFamily: 'var(--font-mono)' }} tickLine={false} axisLine={false} width={40} domain={[(min: number) => Math.floor(min - 0.5), (max: number) => Math.ceil(max + 0.5)]} />
            <Tooltip cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }} labelFormatter={(t) => new Date(t as string).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} contentStyle={{ background: 'var(--paper)', border: '1px solid var(--rule-2)', borderRadius: 0, fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--ink)' }} formatter={(val: any) => [`${Number(val).toFixed(2)} L/min`, 'simulated flow']} />
            {/* usual flow for this time of year */}
            <ReferenceLine y={normal} stroke="var(--watch)" strokeDasharray="4 4" strokeWidth={1.25} />
            <Area type="monotone" dataKey="flow" stroke={flowColor} strokeWidth={2} fill="url(#flowfill)" isAnimationActive dot={false} activeDot={{ r: 3 }} />
            <ReferenceDot x={last.t} y={last.flow} r={4} fill={flowColor} stroke="var(--paper)" strokeWidth={1.5} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <p className="text-[0.86rem] text-[var(--ink-3)]">
        Simulated weekly flow since installation. The dashed line is the usual flow at this time of year in earlier years.
        {yoy != null && ` Year on year: ${fmtPct(yoy)}.`}
      </p>
    </div>
  );
}
