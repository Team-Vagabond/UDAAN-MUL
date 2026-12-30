import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved: Record<string, any>[] = [];
vi.mock('../db', () => ({
  admin: {
    from: (table: string) => {
      const row = table === 'sensors'
        ? { id: 'DRC-01', name: 'Test Mul', village: 'Test', elevation_m: 1200, expected_flow_lpm: 5, active: true, lat: 29.8, lng: 80.5 }
        : { id: 'e1', sensor_id: 'DRC-01', signal_id: null };
      const query: any = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: async () => ({ data: [] }),
        single: async () => ({ data: row }),
        update: (values: Record<string, any>) => { saved.push(values); return query; },
      };
      return query;
    },
  },
}));

vi.mock('../climate/context', () => ({
  climateContext: async () => ({ asOf: '2026-12-29', level: 'medium', climatePoints: 3, reasons: ['Little rain.'] }),
}));

const chat = vi.fn();
vi.mock('./llm', () => ({ chat: (...args: unknown[]) => chat(...args) }));

const runTool = vi.fn();
vi.mock('./tools', () => ({ runTool: (...args: unknown[]) => runTool(...args), TOOL_DEFS: [], AUTONOMOUS_TOOLS: [] }));

const { runInvestigation } = await import('./investigator');

const calls = (...list: [string, string][]) => ({
  model: 'deepseek-ai/deepseek-v4.1-flash',
  message: {
    role: 'assistant', content: '',
    tool_calls: list.map(([name, args], i) => ({ id: `c${i}`, type: 'function', function: { name, arguments: args } })),
  },
});
const dispatch = calls(['request_dispatch', '{"primary_cause":"Low rain","confidence":0.4,"drought_explains":"main"}']);
const final = () => saved[saved.length - 1];

beforeEach(() => { saved.length = 0; chat.mockReset(); runTool.mockReset(); });

describe('investigation', () => {
  it('carries on when a tool keeps throwing', async () => {
    runTool.mockRejectedValue(new Error('imagery timed out'));
    chat.mockResolvedValueOnce(calls(['compare_satellite', '{}'])).mockResolvedValueOnce(dispatch);
    const result = await runInvestigation('e1');
    expect(result.status).toBe('awaiting_approval');
    expect(runTool).toHaveBeenCalledTimes(2); // one retry
  });

  it('hands bad arguments back to the model instead of running the tool', async () => {
    chat.mockResolvedValueOnce(calls(['check_flow_history', '{oops'])).mockResolvedValueOnce(dispatch);
    await runInvestigation('e1');
    expect(runTool).not.toHaveBeenCalled();
    expect(JSON.stringify(chat.mock.calls[1][0].messages)).toContain('not valid JSON');
  });

  it('tells the agent what the rainfall rules found', async () => {
    chat.mockResolvedValueOnce(dispatch);
    await runInvestigation('e1');
    expect(chat.mock.calls[0][0].messages[0].content).toContain('level medium, 3 of 8 rainfall points');
    expect(final().dispatch.climate.level).toBe('medium');
  });

  it('never names an eliminated idea as the cause when no report is filed', async () => {
    runTool.mockImplementation(async (_name: string, args: any, ctx: any) => {
      ctx.hypotheses[args.code] = args;
      return { ok: true, summary: 'noted', data: {} };
    });
    chat.mockResolvedValue({ model: 'm', message: { role: 'assistant', content: 'thinking' } });
    chat.mockResolvedValueOnce(calls(
      ['note_hypothesis', '{"code":"H_season","label":"Seasonal","status":"eliminated","confidence":0.95,"rationale":"r"}'],
      ['note_hypothesis', '{"code":"H_veg","label":"Land cover","status":"weak","confidence":0.25,"rationale":"r"}'],
    ));
    await runInvestigation('e1');
    expect(final().dispatch.primary_cause).toBe('Land cover');
  });

  it('names no cause when the AI is unreachable', async () => {
    chat.mockRejectedValue(new Error('both LLM providers failed'));
    const result = await runInvestigation('e1');
    expect(result.status).toBe('error');
    expect(final()).toMatchObject({ gate_status: 'none', confidence: null });
    expect(final().dispatch.primary_cause).toBe('Could not finish: field visit needed');
    expect(final().dispatch.ranked_causes).toEqual([]);
  });
});
