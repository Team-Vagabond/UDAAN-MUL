// The dry-spell risk rules. Plain arithmetic: no AI, no network, no clock.
// The thresholds are a starting proposal, not validated against real spring data.
import { mean, usualFlow } from '../stats';
import { addDays, daysBetween, inYear, yearOf } from './dates';
import type { RainSeries } from './rain-series';

export type RiskLevel = 'low' | 'medium' | 'high' | 'unknown';

export interface Reason {
  code: 'rain90' | 'monsoon' | 'dry_run' | 'forecast' | 'flow';
  points: number;
  maxPoints: number;
  text: string;                 // plain English shown to the officer
  basis: 'modelled' | 'forecast' | 'simulated';
}

export interface Outlook {
  asOf: string;                 // YYYY-MM-DD
  replay: boolean;
  dataThrough: string;
  usingSavedData: boolean;
  level: RiskLevel;
  climatePoints: number;
  flowPoints: number | null;    // null means flow is unknown
  reasons: Reason[];
  nonClimateFlag: boolean;      // flow falling, rainfall normal
}

export const RULES = {
  minPastYears: 10,
  maxMissingShare: 0.1,
  rain90: [{ rankAtMost: 0.1, points: 3 }, { rankAtMost: 0.2, points: 2 }, { rankAtMost: 1 / 3, points: 1 }],
  monsoon: [{ rankAtMost: 0.2, points: 2 }, { rankAtMost: 1 / 3, points: 1 }],
  dryRun: [{ longerThan: 0.9, points: 2 }, { longerThan: 0.75, points: 1 }],
  dryDayMm: 1,
  forecastBelowShare: 0.25,
  flowBelowPct: [{ below: -20, points: 2 }, { below: -10, points: 1 }],
};

export interface OutlookInput {
  rain: Pick<RainSeries, 'start' | 'values' | 'forecast' | 'usingSavedData'>;
  asOf: string;
  replay: boolean;
  /** Spring flow against its own seasonal normal, in percent. null = unknown. */
  flowAnomalyPct: number | null;
}

export function computeOutlook({ rain, asOf, replay, flowAnomalyPct }: OutlookInput): Outlook {
  // Nothing after asOf is ever read: the series is cut here, before any rule runs.
  const cut = rain.values.slice(0, Math.max(0, daysBetween(rain.start, asOf) + 1));
  while (cut.length && cut[cut.length - 1] == null) cut.pop();
  const series = { start: rain.start, values: cut };
  const dataThrough = addDays(rain.start, cut.length - 1);
  const reasons: Reason[] = [];

  // Stale data (more than 10% of 90 days) is the same as missing data.
  const fresh = daysBetween(dataThrough, asOf) <= 9;
  const rain90 = fresh ? rankRain90(series, dataThrough) : null;
  if (rain90) reasons.push(rain90);
  const monsoon = rankMonsoon(series, dataThrough);
  if (monsoon) reasons.push(monsoon);
  const dry = rankDryRun(series, dataThrough);
  if (dry) reasons.push(dry);
  if (!replay) {
    const ahead = forecastReason(series, rain.forecast, asOf);
    if (ahead) reasons.push(ahead);
  }

  const climatePoints = reasons.reduce((a, r) => a + r.points, 0);

  let flowPoints: number | null = null;
  if (flowAnomalyPct != null) {
    flowPoints = RULES.flowBelowPct.find((t) => flowAnomalyPct < t.below)?.points ?? 0;
    const side = flowAnomalyPct < 0 ? 'below' : 'above';
    reasons.push({
      code: 'flow', points: flowPoints, maxPoints: 2, basis: 'simulated',
      text: `Spring flow is ${Math.abs(Math.round(flowAnomalyPct))}% ${side} its usual level for this time of year (simulated).`,
    });
  }

  const level: RiskLevel = !rain90 ? 'unknown' : levelFor(climatePoints, flowPoints ?? 0);
  return {
    asOf, replay, dataThrough,
    usingSavedData: rain.usingSavedData,
    level, climatePoints, flowPoints, reasons,
    nonClimateFlag: level === 'low' && (flowPoints ?? 0) >= 1,
  };
}

export function levelFor(climate: number, flow: number): Exclude<RiskLevel, 'unknown'> {
  if (climate >= 5 || (climate >= 4 && flow >= 1)) return 'high';
  if (climate >= 3 || (climate >= 2 && flow >= 1)) return 'medium';
  return 'low';
}

type Series = { start: string; values: (number | null)[] };

/** Total for a window, with small gaps filled at the window's average. null if too gappy. */
export function windowTotal(s: Series, from: string, to: string): number | null {
  const first = daysBetween(s.start, from);
  const length = daysBetween(from, to) + 1;
  if (first < 0) return null;
  let sum = 0;
  let seen = 0;
  for (let i = first; i < first + length; i++) {
    const v = s.values[i];
    if (v != null) { sum += v; seen++; }
  }
  if (length - seen > RULES.maxMissingShare * length) return null;
  return (sum / seen) * length;
}

/** Share of past values below this one, counting ties as half. */
export function shareBelow(past: number[], value: number): number {
  const below = past.filter((p) => p < value).length;
  const ties = past.filter((p) => p === value).length;
  return (below + ties / 2) / past.length;
}

function earlierYears<T>(s: Series, year: number, fn: (year: number) => T | null): T[] {
  const out: T[] = [];
  for (let y = yearOf(s.start); y < year; y++) {
    const v = fn(y);
    if (v != null) out.push(v);
  }
  return out;
}

// rank = share of earlier years that were drier
const compared = (rank: number, years: number) =>
  rank <= 0.5
    ? `drier than ${Math.round((1 - rank) * 100)}% of ${years} earlier years`
    : `wetter than ${Math.round(rank * 100)}% of ${years} earlier years`;

function rankRain90(s: Series, end: string): Reason | null {
  const total = windowTotal(s, addDays(end, -89), end);
  if (total == null) return null;
  const past = earlierYears(s, yearOf(end), (y) => {
    const e = inYear(end, y);
    return windowTotal(s, addDays(e, -89), e);
  });
  if (past.length < RULES.minPastYears) return null;
  const rank = shareBelow(past, total); // share of years that were drier
  return {
    code: 'rain90', maxPoints: 3, basis: 'modelled',
    points: RULES.rain90.find((t) => rank <= t.rankAtMost)?.points ?? 0,
    text: `Rain in the last 90 days was ${Math.round(total)} mm, ${compared(rank, past.length)} (normal ${Math.round(mean(past))} mm).`,
  };
}

// From 1 July the current monsoon is scored so far, against the same dates in
// earlier years. Before that, the last complete monsoon is the recharge that matters.
function rankMonsoon(s: Series, end: string): Reason | null {
  const day = end.slice(5);
  const soFar = day >= '07-01' && day < '09-30';
  const year = day >= '07-01' ? yearOf(end) : yearOf(end) - 1;
  const monsoon = (y: number) =>
    windowTotal(s, `${y}-06-01`, soFar ? inYear(end, y) : `${y}-09-30`);
  const total = monsoon(year);
  if (total == null) return null;
  const past = earlierYears(s, year, monsoon);
  if (past.length < RULES.minPastYears) return null;
  const rank = shareBelow(past, total);
  return {
    code: 'monsoon', maxPoints: 2, basis: 'modelled',
    points: RULES.monsoon.find((t) => rank <= t.rankAtMost)?.points ?? 0,
    text: `${soFar ? `The ${year} monsoon so far has brought` : `The ${year} monsoon brought`} ${Math.round(total)} mm, ${compared(rank, past.length)} (normal ${Math.round(mean(past))} mm).`,
  };
}

/** Days in a row under 1 mm, ending on this date. A missing day ends the count. */
export function dryRunLength(s: Series, end: string): number {
  let n = 0;
  for (let i = daysBetween(s.start, end); i >= 0; i--) {
    const v = s.values[i];
    if (v == null || v >= RULES.dryDayMm) break;
    n++;
  }
  return n;
}

function rankDryRun(s: Series, end: string): Reason | null {
  const run = dryRunLength(s, end);
  const past = earlierYears(s, yearOf(end), (y) => {
    const e = inYear(end, y);
    return s.values[daysBetween(s.start, e)] == null ? null : dryRunLength(s, e);
  });
  if (past.length < RULES.minPastYears) return null;
  const rank = shareBelow(past, run);
  return {
    code: 'dry_run', maxPoints: 2, basis: 'modelled',
    points: RULES.dryRun.find((t) => rank > t.longerThan)?.points ?? 0,
    text: run === 0
      ? 'It rained on the latest day of data, so there is no current dry run.'
      : `${run} days in a row with under 1 mm, longer than in ${Math.round(rank * 100)}% of ${past.length} earlier years.`,
  };
}

function forecastReason(s: Series, forecast: RainSeries['forecast'], asOf: string): Reason | null {
  const end = addDays(asOf, 13);
  const next = forecast.filter((f) => f.date >= asOf && f.date <= end && f.mm != null);
  if (next.length < 13) return null;
  const total = (next.reduce((a, f) => a + (f.mm as number), 0) / next.length) * 14;
  const past = earlierYears(s, yearOf(asOf), (y) => {
    const from = inYear(asOf, y);
    return windowTotal(s, from, addDays(from, 13));
  });
  if (past.length < RULES.minPastYears) return null;
  const normal = mean(past);
  return {
    code: 'forecast', maxPoints: 1, basis: 'forecast',
    points: total < RULES.forecastBelowShare * normal ? 1 : 0,
    text: `The next 14 days are forecast to bring ${Math.round(total)} mm (normal for these dates ${Math.round(normal)} mm).`,
  };
}

/**
 * Latest flow against the same time of year in earlier years. null when there is
 * no current reading or nothing to compare with: unknown is not the same as normal.
 */
export function flowAnomaly(
  readings: { ts: string; flow_lpm: number }[],
  asOf: string,
  sensorActive: boolean,
): number | null {
  if (!sensorActive) return null;
  const upTo = readings.filter((r) => r.ts.slice(0, 10) <= asOf).sort((a, b) => a.ts.localeCompare(b.ts));
  const latest = upTo[upTo.length - 1];
  if (!latest || daysBetween(latest.ts.slice(0, 10), asOf) > 21) return null;
  const history = upTo.map((r) => ({ ts: r.ts, discharge_l_min: r.flow_lpm }));
  const { baseline, n } = usualFlow(history, new Date(latest.ts));
  if (n < 3 || !baseline) return null;
  return ((latest.flow_lpm - baseline) / baseline) * 100;
}
