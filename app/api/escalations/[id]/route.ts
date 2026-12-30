import { admin } from '@/lib/db';
import { bad, json } from '@/lib/http';
import { detectAnomaly, round, usualFlow, yearOnYearPct } from '@/lib/stats';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data: esc } = await admin.from('escalations').select('*').eq('id', id).single();
  if (!esc) return bad('escalation not found', 404);
  const { data: sensor } = await admin.from('sensors').select('*').eq('id', esc.sensor_id).single();
  const { data: signal } = esc.signal_id
    ? await admin.from('signals').select('*').eq('id', esc.signal_id).single()
    : { data: null };
  const { data: messages } = await admin
    .from('messages').select('*').eq('escalation_id', id).order('sent_at', { ascending: true });

  // Flow history for the case chart, up to when the case was worked, with the
  // same "usual flow" the agent uses.
  let flow: unknown = null;
  if (sensor) {
    const { data: rs } = await admin
      .from('readings').select('flow_lpm, ts')
      .eq('sensor_id', esc.sensor_id)
      .lte('ts', esc.completed_at ?? new Date().toISOString())
      .order('ts', { ascending: true });
    const series = (rs ?? []).map((r) => ({ ts: r.ts as string, discharge_l_min: r.flow_lpm as number }));
    const last = series.at(-1);
    if (last) {
      const at = new Date(last.ts);
      const { baseline } = usualFlow(series, at);
      if (Number.isFinite(baseline)) {
        flow = {
          series: series.map((r) => ({ t: r.ts, flow: r.discharge_l_min })),
          current: last.discharge_l_min,
          normal_now: round(baseline, 2),
          deficit_pct: detectAnomaly(last.discharge_l_min, series, at).anomalyPct,
          yoy_pct: yearOnYearPct(series.map((r) => r.discharge_l_min)),
        };
      }
    }
  }

  return json({ escalation: esc, sensor, signal, messages: messages ?? [], flow });
}
