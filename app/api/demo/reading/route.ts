import { admin } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { bad, json } from '@/lib/http';
import { assessSensor } from '@/lib/agent/assess';
import { usualFlow } from '@/lib/stats';

export const dynamic = 'force-dynamic';

// Stands in for a sensor in the spring: one simulated reading 22% below usual.
const SPRING = 'DRC-02';

export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const { data: rows } = await admin.from('readings').select('flow_lpm, ts').eq('sensor_id', SPRING).order('ts', { ascending: true });
  const usual = usualFlow((rows ?? []).map((r) => ({ ts: r.ts as string, discharge_l_min: r.flow_lpm as number })), new Date()).baseline;
  if (!Number.isFinite(usual)) return bad('This spring has no earlier readings to compare with.', 409);

  const { error } = await admin.from('readings').insert({
    sensor_id: SPRING, flow_lpm: Number((usual * 0.78).toFixed(2)), synthetic: true,
  });
  if (error) return bad('The reading could not be saved.', 502);

  const res = await assessSensor(SPRING);
  if (!res) return bad('Spring not found.', 404);
  return json({ signal: res.signal });
}

const DAY = 86_400_000;

/**
 * Undo for the demo. The seeded readings are whole weeks apart, so they share one
 * time of day; anything at another time was added by the button.
 */
export async function DELETE(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const { data: rows, error } = await admin.from('readings').select('id, ts').eq('sensor_id', SPRING).order('ts', { ascending: true });
  if (error) return bad('The readings could not be read.', 502);
  if (!rows?.length) return json({ removed: 0 });

  const seeded = Date.parse(rows[0].ts) % DAY;
  const added = rows.filter((r) => Date.parse(r.ts) % DAY !== seeded);
  if (!added.length) return json({ removed: 0 });

  // the watch log records first, so a failure leaves the readings to try again
  const logs = await admin.from('signals').delete().eq('sensor_id', SPRING).gte('detected_at', added[0].ts);
  if (logs.error) return bad('The watch log records could not be removed.', 502);
  const gone = await admin.from('readings').delete().in('id', added.map((r) => r.id));
  if (gone.error) return bad('The demo readings could not be removed.', 502);
  return json({ removed: added.length });
}
