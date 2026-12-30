// Springs and their readings: from the database, or the built-in demo list when
// the database cannot be used. The caller is told which, and the page says so.
import { admin } from './db';
import { generateFlowHistory, SENSOR_SEEDS } from './synthetic';

export interface Spring {
  id: string;
  name: string;
  village: string;
  lat: number;
  lng: number;
  active: boolean;
  readings: { ts: string; flow_lpm: number }[];
  openCase: { id: string; status: string } | null;
}

export interface SpringData {
  source: 'database' | 'demo';
  note: string | null;
  springs: Spring[];
}

const DB_TIMEOUT_MS = 4000;
// After a failure, do not make every visitor wait for the same dead database.
const RETRY_AFTER_MS = 60_000;
let downSince = 0;

export const databaseRecentlyDown = () => Date.now() - downSince < RETRY_AFTER_MS;

const UNREACHABLE = 'The database cannot be reached, so the built-in demo springs are shown. Approvals are not saved.';

export async function getSprings(): Promise<SpringData> {
  if (databaseRecentlyDown()) return demo(UNREACHABLE);
  try {
    const springs = await withTimeout(fromDatabase(), DB_TIMEOUT_MS);
    if (springs.length) return { source: 'database', note: null, springs };
    return demo('The database has no springs yet, so the built-in demo springs are shown.');
  } catch {
    downSince = Date.now();
    return demo(UNREACHABLE);
  }
}

async function fromDatabase(): Promise<Spring[]> {
  const { data: sensors, error } = await admin.from('sensors').select('*').order('id');
  if (error) throw new Error(error.message);

  return Promise.all(
    (sensors ?? []).map(async (s) => {
      const [readings, cases] = await Promise.all([
        admin.from('readings').select('flow_lpm, ts').eq('sensor_id', s.id).order('ts', { ascending: false }).limit(400),
        admin.from('escalations').select('id, status').eq('sensor_id', s.id).order('created_at', { ascending: false }).limit(1),
      ]);
      if (readings.error) throw new Error(readings.error.message);
      return {
        id: s.id, name: s.name, village: s.village, lat: s.lat, lng: s.lng, active: s.active,
        readings: readings.data ?? [],
        openCase: cases.data?.[0] ?? null,
      };
    }),
  );
}

function demo(note: string): SpringData {
  return {
    source: 'demo',
    note,
    springs: SENSOR_SEEDS.map((s) => ({
      id: s.id, name: s.name, village: s.village, lat: s.lat, lng: s.lng, active: s.active,
      readings: generateFlowHistory(s, 130),
      openCase: null,
    })),
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
