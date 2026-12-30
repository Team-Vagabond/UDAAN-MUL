// The case report comes from a model, which does not always follow the schema.
// Everything the pages loop over is forced into the right shape here.

/** A list, whether the model sent a list, a JSON string of one, or one plain item. */
function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return value && typeof value === 'object' ? [value] : [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // plain text: keep it as one item
  }
  return [value];
}

const text = (value: unknown) => list(value).filter((x): x is string => typeof x === 'string');
const objects = (value: unknown) =>
  list(value).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x));

export function cleanDispatch(args: Record<string, unknown>): Record<string, unknown> {
  // some models flatten the first cause into the top level
  const causes = objects(args.ranked_causes);
  if (!causes.length && typeof args.cause === 'string') causes.push(args);

  return {
    ...args,
    primary_cause: args.primary_cause || causes[0]?.cause || '',
    ranked_causes: causes.map((c) => ({
      cause: String(c.cause ?? ''),
      confidence: c.confidence,
      evidence: text(c.evidence),
      counter_evidence: text(c.counter_evidence),
    })),
    recommended_actions: objects(args.recommended_actions),
  };
}
