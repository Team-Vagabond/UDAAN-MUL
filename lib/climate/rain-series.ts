// One daily rainfall series for the district: fetch, merge, keep gaps, cache, fall back.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { addDays, daysBetween, todayNepal } from './dates';

// One point for all seven springs: the rainfall grid is about 10 km wide.
export const DISTRICT_POINT = { lat: 29.76, lng: 80.57 };
// A year before 2001, so replay from 2011 has ten earlier years to compare with.
export const SERIES_START = '2000-01-01';
const CACHE_MS = 6 * 3600_000;

export interface RainSeries {
  start: string;              // date of values[0]
  values: (number | null)[];  // observed (modelled) mm per day; null = missing, never 0
  forecast: { date: string; mm: number | null }[];
  downloaded: string;
  usingSavedData: boolean;
}

interface Daily {
  time: string[];
  precipitation_sum: (number | null)[];
}

/**
 * Archive values first; recent days the archive has not filled come from the
 * forecast API's past_days. Today and later count only as forecast.
 */
export function mergeSeries(archive: Daily, recent: Daily, today: string, start = SERIES_START) {
  const byDate = new Map<string, number | null>();
  archive.time.forEach((d, i) => byDate.set(d, archive.precipitation_sum[i] ?? null));
  recent.time.forEach((d, i) => {
    if (byDate.get(d) == null) byDate.set(d, recent.precipitation_sum[i] ?? null);
  });

  const values: (number | null)[] = [];
  const length = daysBetween(start, today); // up to yesterday
  for (let i = 0; i < length; i++) values.push(byDate.get(addDays(start, i)) ?? null);
  // trailing days with nothing yet are not part of the series
  while (values.length && values[values.length - 1] == null) values.pop();

  const forecast = recent.time
    .map((date, i) => ({ date, mm: recent.precipitation_sum[i] ?? null }))
    .filter((f) => f.date >= today);
  return { start, values, forecast };
}

async function getDaily(url: string): Promise<Daily> {
  const r = await fetch(url, { signal: AbortSignal.timeout(45_000), cache: 'no-store' });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  if (!j.daily?.time?.length) throw new Error('Open-Meteo returned no data');
  return j.daily as Daily;
}

export async function downloadRain(today = todayNepal()): Promise<RainSeries> {
  const where = `latitude=${DISTRICT_POINT.lat}&longitude=${DISTRICT_POINT.lng}&daily=precipitation_sum&timezone=Asia%2FKathmandu`;
  const [archive, recent] = await Promise.all([
    getDaily(`https://archive-api.open-meteo.com/v1/archive?${where}&start_date=${SERIES_START}&end_date=${today}`),
    getDaily(`https://api.open-meteo.com/v1/forecast?${where}&past_days=14&forecast_days=16`),
  ]);
  return { ...mergeSeries(archive, recent, today), downloaded: today, usingSavedData: false };
}

async function savedRain(): Promise<RainSeries> {
  const file = path.join(process.cwd(), 'data', 'rain-darchula.json');
  const saved = JSON.parse(await readFile(file, 'utf8')) as RainSeries;
  const today = todayNepal();
  return { ...saved, forecast: saved.forecast.filter((f) => f.date >= today), usingSavedData: true };
}

let cache: { at: number; series: RainSeries } | null = null;

export async function getRainSeries(): Promise<RainSeries> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.series;
  try {
    const series = await downloadRain();
    cache = { at: Date.now(), series };
    return series;
  } catch {
    return savedRain(); // not cached, so the next request tries the API again
  }
}
