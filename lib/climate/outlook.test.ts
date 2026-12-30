import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, inYear, todayNepal } from './dates';
import { computeOutlook, dryRunLength, flowAnomaly, levelFor, shareBelow, windowTotal } from './outlook';
import { mergeSeries } from './rain-series';

const START = '2000-01-01';

/** Rain every day; each year a little different so ranks are not all ties. */
function series(end: string, mm = (date: string) => 3 + (Number(date.slice(0, 4)) % 7) * 0.1) {
  const values: (number | null)[] = [];
  for (let i = 0; i <= daysBetween(START, end); i++) values.push(mm(addDays(START, i)));
  return { start: START, values, forecast: [], usingSavedData: false };
}

const normal = (date: string) => 3 + (Number(date.slice(0, 4)) % 7) * 0.1;
const run = (rain: ReturnType<typeof series>, asOf: string, flow: number | null = null) =>
  computeOutlook({ rain, asOf, replay: true, flowAnomalyPct: flow });

describe('levels', () => {
  it('gives Low in a wet year', () => {
    const rain = series('2020-03-31', (d) => (d >= '2019-01-01' ? 8 : normal(d)));
    expect(run(rain, '2020-03-31').level).toBe('low');
  });

  it('gives High in a very dry year', () => {
    const rain = series('2021-01-03', (d) => (d >= '2020-06-01' ? 0.2 : normal(d)));
    const o = run(rain, '2021-01-03');
    expect(o.level).toBe('high');
    expect(o.climatePoints).toBe(7); // 90 days 3, monsoon 2, dry run 2
  });

  it('keeps Low and sets the flag when flow falls but rain is normal', () => {
    const o = run(series('2020-03-31', (d) => (d >= '2019-01-01' ? 8 : normal(d))), '2020-03-31', -30);
    expect(o).toMatchObject({ level: 'low', flowPoints: 2, nonClimateFlag: true });
  });

  it('follows the threshold table', () => {
    expect(levelFor(5, 0)).toBe('high');
    expect(levelFor(4, 1)).toBe('high');
    expect(levelFor(4, 0)).toBe('medium');
    expect(levelFor(3, 0)).toBe('medium');
    expect(levelFor(2, 1)).toBe('medium');
    expect(levelFor(2, 0)).toBe('low');
    expect(levelFor(1, 2)).toBe('low');
  });

  it('scores flow only past each boundary', () => {
    const rain = series('2020-03-31');
    const points = (f: number) => run(rain, '2020-03-31', f).flowPoints;
    expect([points(-10), points(-10.1), points(-20), points(-20.1)]).toEqual([0, 1, 1, 2]);
  });

  it('is unknown without usable 90-day rain', () => {
    const rain = series('2020-03-31');
    for (let i = rain.values.length - 30; i < rain.values.length - 10; i++) rain.values[i] = null;
    expect(run(rain, '2020-03-31').level).toBe('unknown');
  });

  it('is unknown when the data stops long before the date', () => {
    expect(run(series('2020-01-01'), '2020-03-31').level).toBe('unknown');
  });

  it('needs ten earlier years, which replay has from 2011', () => {
    expect(run(series('2009-06-30'), '2009-06-30').level).toBe('unknown');
    expect(run(series('2011-01-01'), '2011-01-01').level).not.toBe('unknown');
  });
});

describe('flow', () => {
  const readings = [2024, 2025, 2026].flatMap((y) =>
    [1, 8, 15, 22].map((d) => ({ ts: `${y}-06-${String(d).padStart(2, '0')}T00:00:00Z`, flow_lpm: y === 2026 ? 4 : 5 })),
  );

  it('compares with earlier years only', () => {
    expect(flowAnomaly(readings, '2026-06-23', true)).toBeCloseTo(-20);
  });

  it('is unknown, not normal, when the sensor is inactive or stale', () => {
    expect(flowAnomaly(readings, '2026-06-23', false)).toBeNull();
    expect(flowAnomaly(readings, '2026-09-01', true)).toBeNull();
    const o = run(series('2020-03-31'), '2020-03-31', null);
    expect(o.flowPoints).toBeNull();
    expect(o.reasons.some((r) => r.code === 'flow')).toBe(false);
  });
});

describe('gaps', () => {
  it('does not count a missing day as dry', () => {
    const s = { start: START, values: [0, 0, null, 0, 0] };
    expect(dryRunLength(s, addDays(START, 4))).toBe(2);
  });

  it('refuses a window with more than 10% missing', () => {
    const s = { start: START, values: [1, 1, 1, 1, 1, 1, 1, 1, 1, null] as (number | null)[] };
    expect(windowTotal(s, START, addDays(START, 9))).toBeCloseTo(10);
    s.values[8] = null;
    expect(windowTotal(s, START, addDays(START, 9))).toBeNull();
  });

  it('keeps gaps as null when merging, and keeps today out of the observed series', () => {
    const merged = mergeSeries(
      { time: ['2020-01-01', '2020-01-02', '2020-01-03'], precipitation_sum: [1, null, null] },
      { time: ['2020-01-03', '2020-01-04', '2020-01-05'], precipitation_sum: [2, 9, 4] },
      '2020-01-04',
      '2020-01-01',
    );
    expect(merged.values).toEqual([1, null, 2]);
    expect(merged.forecast.map((f) => f.date)).toEqual(['2020-01-04', '2020-01-05']);
  });
});

describe('replay', () => {
  it('gives the same answer when all later data is deleted', () => {
    const whole = series('2025-12-31', (d) => (d >= '2020-10-01' && d < '2021-02-01' ? 0 : normal(d)));
    const cut = { ...whole, values: whole.values.slice(0, daysBetween(START, '2021-01-03') + 1) };
    whole.forecast = [{ date: '2021-01-04', mm: 500 }] as never;
    expect(run(whole, '2021-01-03')).toEqual(run(cut, '2021-01-03'));
  });

  it('never uses the forecast', () => {
    expect(run(series('2021-01-03'), '2021-01-03').reasons.some((r) => r.code === 'forecast')).toBe(false);
  });
});

describe('dates', () => {
  it('handles New Year, 29 February and Nepal time', () => {
    expect(addDays('2020-12-31', 1)).toBe('2021-01-01');
    expect(inYear('2024-02-29', 2023)).toBe('2023-02-28');
    expect(todayNepal(new Date('2026-12-29T19:00:00Z'))).toBe('2026-12-30');
  });

  it('counts ties as half', () => {
    expect(shareBelow([1, 2, 2, 3], 2)).toBe(0.5);
  });

  it('scores last year monsoon until July, then this one so far', () => {
    const text = (d: string) => run(series(d), d).reasons.find((r) => r.code === 'monsoon')?.text;
    expect(text('2020-06-30')).toContain('2019 monsoon brought');
    expect(text('2020-08-15')).toContain('2020 monsoon so far');
    expect(text('2020-09-30')).toContain('2020 monsoon brought');
  });
});
