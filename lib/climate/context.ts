// What the rainfall rules say about one spring today, for the investigating agent.
import { todayNepal } from './dates';
import { computeOutlook, flowAnomaly } from './outlook';
import { getRainSeries } from './rain-series';

export interface ClimateContext {
  asOf: string;
  level: string;
  climatePoints: number;
  reasons: string[];
}

export async function climateContext(
  sensor: { active: boolean },
  readings: { ts: string; flow_lpm: number }[],
): Promise<ClimateContext> {
  const asOf = todayNepal();
  const o = computeOutlook({
    rain: await getRainSeries(),
    asOf,
    replay: false,
    flowAnomalyPct: flowAnomaly(readings, asOf, sensor.active),
  });
  return { asOf, level: o.level, climatePoints: o.climatePoints, reasons: o.reasons.map((r) => r.text) };
}
