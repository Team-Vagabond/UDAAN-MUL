import { describe, expect, it } from 'vitest';
import { flowAnomaly } from './climate/outlook';
import { generateFlowHistory, SENSOR_SEEDS } from './synthetic';
import { detectAnomaly, flowBand } from './stats';

describe('usual flow', () => {
  it('gives the outlook and the investigation the same anomaly for every spring', () => {
    for (const seed of SENSOR_SEEDS) {
      const readings = generateFlowHistory(seed, 130);
      const series = readings.map((r) => ({ ts: r.ts, discharge_l_min: r.flow_lpm }));
      const last = readings[readings.length - 1];
      const shown = flowAnomaly(readings, last.ts.slice(0, 10), true)!;
      const agent = detectAnomaly(last.flow_lpm, series, new Date(last.ts)).anomalyPct;
      expect(agent).toBeCloseTo(shown, 0);
    }
  });
});

describe('flowBand', () => {
  it('warns only after two low readings, and opens a case past the deeper line', () => {
    expect(flowBand(-10, -20)).toBe('normal');
    expect(flowBand(-20, -2)).toBe('low_once');
    expect(flowBand(-20, -18)).toBe('warning');
    expect(flowBand(-44, -2)).toBe('case');
  });
});
