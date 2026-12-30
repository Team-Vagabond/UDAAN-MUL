import { describe, expect, it } from 'vitest';
import { cleanDispatch } from './dispatch';

describe('case report from the model', () => {
  it('turns a flattened, mistyped report into lists', () => {
    const d = cleanDispatch({ ranked_causes: '', cause: 'Clearing', confidence: 'Moderate', evidence: 'Ward report', recommended_actions: 'visit' });
    expect(d.primary_cause).toBe('Clearing');
    expect(d.ranked_causes).toEqual([{ cause: 'Clearing', confidence: 'Moderate', evidence: ['Ward report'], counter_evidence: [] }]);
    expect(d.recommended_actions).toEqual([]);
  });

  it('reads a list sent as JSON text', () => {
    const d = cleanDispatch({ primary_cause: 'x', ranked_causes: '[{"cause":"x","evidence":["a"]}]' });
    expect(d.ranked_causes).toMatchObject([{ cause: 'x', evidence: ['a'] }]);
  });
});
