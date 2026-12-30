import { admin } from '../db';
import { env } from '../env';
import { cleanDispatch } from './dispatch';
import { chat, type ChatMessage, type ChatSession } from './llm';
import { addUsage, newMeter, costLabel, costNpr } from './cost';
import { AUTONOMOUS_TOOLS, TOOL_DEFS, runTool, type Ctx, type ToolResult } from './tools';
import { FIELD_NOTES } from '../synthetic';
import { climateContext, type ClimateContext } from '../climate/context';

const MAX_STEPS = 12;

export interface TraceEntry {
  t: string;
  kind: 'trigger' | 'plan' | 'agent' | 'tool' | 'retry' | 'gate' | 'note' | 'done' | 'error' | 'action' | 'decision';
  step?: number;
  actor?: string;
  model?: string;
  tool?: string;
  args?: unknown;
  result?: string;
  error?: string;
  ms?: number;
  content?: string;
  confidence?: number;
  tokens?: { p: number; c: number };
}

function climateText(c: ClimateContext | null): string {
  if (!c) return '';
  return `
DRY-SPELL RULES FOR TODAY (computed in code, not by you): level ${c.level}, ${c.climatePoints} of 8 rainfall points.
${c.reasons.map((r) => `- ${r}`).join('\n')}
A key question for the water desk is whether drought explains this decline, because the action differs.
In request_dispatch set drought_explains to "main", "partly", "no" or "unclear". If rainfall looks normal,
look for another cause. A dry spell does not rule out a second cause.
`;
}

/** The rainfall rules are extra evidence: an investigation still runs without them. */
async function loadClimate(sensor: any): Promise<ClimateContext | null> {
  try {
    const { data } = await admin
      .from('readings').select('flow_lpm, ts').eq('sensor_id', sensor.id).order('ts', { ascending: false }).limit(400);
    return await climateContext(sensor, data ?? []);
  } catch {
    return null;
  }
}

function systemPrompt(sensor: any, degraded: boolean, climate: ClimateContext | null): string {
  return `You are Mul, an autonomous spring-investigation agent inside the spring-monitoring portal
of a rural municipality (gaunpalika) in Darchula, Nepal. You work for the municipality's own
water & sanitation desk and its ward offices — not a district or central authority.

GOAL: a monitored spring is losing discharge. Work out WHY, with honest confidence, then hand a
ready-to-approve case to the municipal water desk. You are NOT given a script — you decide which
evidence to gather next.

The spring:
- ${sensor.name} (${sensor.id}), ${sensor.village}, ${sensor.elevation_m} m
- expected discharge ~${sensor.expected_flow_lpm} L/min
${FIELD_NOTES[sensor.id] ? `\nLOCAL CONTEXT ON FILE (a lead to VERIFY against your evidence, not proof of cause). It is simulated for this demo: whenever you mention it, call it a simulated report:\n- ${FIELD_NOTES[sensor.id]}\n` : ''}${climateText(climate)}
HOW TO WORK
1. First establish that the observation is trustworthy (check_sensor), then whether this is just
   normal seasonal variation (check_flow_history).
2. Then investigate environmental causes with the geospatial tools. Maintain COMPETING hypotheses
   (rainfall deficit, vegetation/land-cover loss, recharge-area urbanisation, groundwater
   abstraction, a physical disturbance, sensor fault, plain seasonality). Call note_hypothesis
   every time evidence moves a hypothesis.
3. Never turn a correlation into a proven cause. "Vegetation fell" is evidence for a hypothesis.
4. If a tool fails, decide whether to retry or work around it. Do not give up on one failure.
5. Stop gathering evidence when another test would not meaningfully change the ranking — not when
   you simply have "an answer". You are rewarded for reducing uncertainty honestly.
6. When ready, call request_dispatch. That drafts the case and STOPS for a person at the water
   desk to accept it. You never file anything yourself.
${degraded ? '\nDEGRADED CONDITIONS: the sensor is offline, rainfall data is stale, and satellite imagery is unavailable. Do the best honest assessment you can, keep confidence LOW, and recommend a field visit rather than guessing a confident cause.\n' : ''}
Keep each message to 2-3 sentences: what you now believe and what you will check next, then the tool call.`;
}

export interface RunResult {
  status: string;
  steps: number;
  toolFailures: number;
  costNpr: number | null;
  gate: boolean;
}

/** A thrown error (timeout, bad response) becomes a failed result the agent can read. */
async function safeRunTool(name: string, args: unknown, ctx: Ctx): Promise<ToolResult> {
  try {
    return await runTool(name, args, ctx);
  } catch (e) {
    const error = (e as Error).message.slice(0, 200);
    return { ok: false, summary: `${name} failed: ${error}`, data: { error }, error, retryable: true };
  }
}

// One investigation at a time, so parallel requests do not hit the LLM rate limit.
let running: Promise<unknown> = Promise.resolve();

export function runInvestigation(
  escalationId: string,
  opts: { degraded?: boolean } = {},
): Promise<RunResult> {
  const run = running.then(() => investigate(escalationId, opts));
  running = run.catch(() => {});
  return run;
}

async function investigate(
  escalationId: string,
  opts: { degraded?: boolean },
): Promise<RunResult> {
  const { data: esc } = await admin.from('escalations').select('*').eq('id', escalationId).single();
  if (!esc) throw new Error('escalation not found');
  const { data: sensor } = await admin.from('sensors').select('*').eq('id', esc.sensor_id).single();
  if (!sensor) throw new Error('sensor not found');
  const { data: sig } = esc.signal_id
    ? await admin.from('signals').select('*').eq('id', esc.signal_id).single()
    : { data: null };

  const degraded = !!opts.degraded || !!esc.degraded;
  const ctx: Ctx = { escalationId, sensor, degraded, attempts: {}, hypotheses: {}, evidence: {} };
  const meter = newMeter();
  const trace: TraceEntry[] = [];
  const now = () => new Date().toISOString();
  const push = (e: Omit<TraceEntry, 't'>) => trace.push({ t: now(), ...e });

  await admin.from('escalations').update({ status: 'investigating', error: null, degraded }).eq('id', escalationId);

  push({
    kind: 'trigger',
    actor: 'system',
    content: `${esc.trigger_kind === 'scheduled' ? 'Scheduled monitoring sweep' : esc.trigger_kind === 'threshold' ? 'Threshold crossed on a scheduled sweep' : 'Manual investigation'} · source ${sensor.id} · run ${esc.run_id ?? escalationId.slice(0, 8)}${degraded ? ' · degraded conditions' : ''}`,
  });

  const climate = await loadClimate(sensor);
  if (climate) {
    push({ kind: 'note', actor: 'system', content: `Dry-spell rules today: ${climate.level} (${climate.climatePoints} of 8 rainfall points).` });
  }

  // No scripted plan. The goal and the tools are given; the agent's first message IS its plan.
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(sensor, degraded, climate) },
    {
      role: 'user',
      content:
        `A sustained decline was flagged by the code-side monitor: "${sig?.headline ?? 'discharge is well below the seasonal baseline'}". ` +
        `Pre-computed indicators: ${JSON.stringify(sig?.metrics ?? {})}. ` +
        `Decide how to investigate. Start by stating, in one sentence, what you will check and in what order — then make your first tool call.`,
    },
  ];

  const session: ChatSession = {};
  let llmError: string | null = null;
  let status = 'investigating';
  let step = 0;
  let toolFailures = 0;
  let noToolStreak = 0;
  let askedAgain = false;

  for (; step < MAX_STEPS; step++) {
    // Model routing: cheap recon model until environmental evidence is in, then the frontier
    // model for the judgement. In degraded mode the frontier model is rate-limited → stay on fallback.
    const haveEnv = !!(ctx.evidence.rainfall || ctx.evidence.satellite || ctx.evidence.recharge);
    const forceGate = step >= MAX_STEPS - 2 || noToolStreak >= 2;
    // Routing: cheap recon model first, frontier model once environmental evidence is in and
    // for the final case draft. In degraded mode the frontier model is rate-limited, so recon
    // stays on the fallback — but the case draft still gets one frontier call.
    const model = forceGate
      ? env.llmModelFrontier
      : degraded
        ? env.llmModelFast
        : haveEnv
          ? env.llmModelFrontier
          : env.llmModelFast;
    if (forceGate) {
      messages.push({
        role: 'user',
        content: 'Enough evidence has been gathered. Call request_dispatch now with your ranked causes, honest confidence, explanation and uncertainty.',
      });
    }

    let res;
    try {
      res = await chat({
        model,
        messages,
        tools: forceGate ? TOOL_DEFS.filter((t) => t.function.name === 'request_dispatch') : AUTONOMOUS_TOOLS.concat(TOOL_DEFS.filter((t) => t.function.name === 'request_dispatch')),
        toolChoice: forceGate ? 'required' : 'auto',
        maxTokens: forceGate ? 3000 : 1400, // the full report must not be cut off
        session,
      });
    } catch (e) {
      llmError = (e as Error).message;
      push({ kind: 'error', step: step + 1, actor: 'system', content: `LLM call failed: ${llmError}` });
      status = 'error';
      break;
    }
    addUsage(meter, res.model, res.usage);
    if (res.switchedBecause) {
      push({ kind: 'retry', step: step + 1, actor: 'system', content: `Main LLM failed (${res.switchedBecause.slice(0, 160)}). Using the backup, ${res.model}, for the rest of this investigation.` });
    }
    const msg = res.message;
    messages.push({ ...msg, content: msg.content ?? '' });
    if (msg.content?.trim()) {
      push({
        kind: 'agent',
        step: step + 1,
        actor: 'agent',
        model: res.model,
        content: msg.content.trim(),
        tokens: { p: res.usage?.prompt_tokens ?? 0, c: res.usage?.completion_tokens ?? 0 },
      });
    }

    if (!msg.tool_calls?.length) {
      noToolStreak++;
      messages.push({ role: 'user', content: 'Call a tool, or call request_dispatch if further testing would not change the ranking.' });
      continue;
    }
    noToolStreak = 0;

    let gated = false;
    for (const tc of msg.tool_calls) {
      let args: any;
      try {
        args = JSON.parse(tc.function.arguments || '{}');
      } catch {
        toolFailures++;
        const error = 'arguments were not valid JSON; call the tool again with a valid JSON object';
        push({ kind: 'tool', step: step + 1, actor: 'tool', tool: tc.function.name, error, result: `${tc.function.name}: bad arguments` });
        messages.push({ role: 'tool', tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify({ error }) });
        continue;
      }

      if (tc.function.name === 'request_dispatch') {
        args = cleanDispatch(args);
        // ask once more for a report with no cause or no drought answer
        if (!askedAgain && step < MAX_STEPS - 1 && (!args.primary_cause || !args.drought_explains)) {
          askedAgain = true;
          const error = 'the report is incomplete: call request_dispatch again with primary_cause, ranked_causes as an array, and drought_explains';
          push({ kind: 'tool', step: step + 1, actor: 'tool', tool: tc.function.name, error, result: 'request_dispatch: incomplete report sent back' });
          messages.push({ role: 'tool', tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify({ error }) });
          continue;
        }
        ctx.dispatch = args;
        push({
          kind: 'gate',
          step: step + 1,
          actor: 'agent',
          tool: 'request_dispatch',
          confidence: Number(args.confidence),
          content: `Primary cause: "${args.primary_cause}". Case drafted for the municipal water desk — HUMAN APPROVAL REQUIRED before it is filed.`,
        });
        messages.push({ role: 'tool', tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify({ ok: true, status: 'awaiting human approval' }) });
        status = 'awaiting_approval';
        gated = true;
        break;
      }

      const t0 = Date.now();
      let out = await safeRunTool(tc.function.name, args, ctx);
      // one automatic retry for a retryable failure — visible in the trace
      if (!out.ok && out.retryable) {
        toolFailures++;
        push({ kind: 'tool', step: step + 1, actor: 'tool', tool: tc.function.name, args, error: out.error, result: out.summary, ms: Date.now() - t0 });
        await new Promise((r) => setTimeout(r, 900));
        const r0 = Date.now();
        out = await safeRunTool(tc.function.name, args, ctx);
        push({ kind: 'retry', step: step + 1, actor: 'tool', tool: tc.function.name, result: out.summary, ms: Date.now() - r0, error: out.ok ? undefined : out.error });
      } else {
        if (!out.ok) toolFailures++;
        push({
          kind: tc.function.name === 'note_hypothesis' ? 'note' : 'tool',
          step: step + 1,
          actor: 'tool',
          tool: tc.function.name,
          args,
          result: out.summary,
          error: out.ok ? undefined : out.error,
          ms: Date.now() - t0,
        });
      }
      messages.push({ role: 'tool', tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify(out.data) });
    }
    if (gated) break;
  }

  // No LLM left: keep the evidence, name no cause.
  if (status === 'error') {
    ctx.dispatch = {
      primary_cause: 'Could not finish: field visit needed',
      explanation: 'The AI service stopped answering before the investigation finished. No cause has been determined. Any evidence collected up to that point is shown below.',
      ranked_causes: [],
      uncertainty: 'No cause was assessed. Send someone to look at the spring.',
    };
  }

  // agent stopped without a usable dispatch → synthesise one from the hypothesis state
  if (status !== 'error' && !ctx.dispatch?.primary_cause) {
    // an eliminated idea is not a cause, however sure the agent was in ruling it out
    const sorted = Object.values(ctx.hypotheses)
      .filter((h: any) => h.status !== 'eliminated')
      .sort((a: any, b: any) => b.confidence - a.confidence);
    const ranked = sorted
      .filter((h: any) => h.confidence >= 0.2)
      .map((h: any) => ({
        cause: h.label,
        confidence: h.confidence >= 0.6 ? 'High' : h.confidence >= 0.4 ? 'Moderate' : 'Low',
        evidence: [h.rationale],
        counter_evidence: [],
      }));
    const conf = sorted[0]?.confidence ?? (degraded ? 0.25 : 0.35);
    const drop = ctx.evidence.flow?.anomaly_pct;
    const dropEn = drop == null ? 'below' : `~${Math.abs(Math.round(drop))}% below`;
    const dropNe = drop == null ? '' : `करिब ${Math.abs(Math.round(drop))}% `;
    const primary = degraded && conf < 0.45
      ? 'Cause not resolved — remote data was degraded (offline sensor, stale rainfall, no imagery)'
      : (ranked[0]?.cause ?? 'Cause not resolved from remote data');
    ctx.dispatch = {
      ...(ctx.dispatch ?? {}),
      primary_cause: ctx.dispatch?.primary_cause || primary,
      confidence: ctx.dispatch?.confidence ?? conf,
      ranked_causes: (ctx.dispatch?.ranked_causes?.length ? ctx.dispatch.ranked_causes : ranked),
      explanation: ctx.dispatch?.explanation ||
        `${sensor.name} is ${dropEn} its seasonal baseline. ` +
        `${degraded ? 'This run was degraded — the sensor is offline, rainfall data is stale and no clear satellite scene was available, so confidence is low. ' : ''}` +
        `The ranking above is from the recorded hypothesis state; a field visit is needed to confirm.`,
      uncertainty: ctx.dispatch?.uncertainty || 'A field visit is needed to confirm the cause; the topographic recharge estimate may differ from the true springshed.',
      sms_brief_ne: ctx.dispatch?.sms_brief_ne ||
        `${sensor.name} को पानी सामान्यभन्दा ${dropNe}घटेको छ। ${degraded ? 'सेन्सर बन्द भएकाले कारण टाढाबाट पक्का भएन। ' : ''}कृपया वडा र नगरपालिका खानेपानी शाखा र वडा कार्यालयलाई खबर गरी स्थलगत निरीक्षण गर्नुहोस्।`,
      sms_brief_en: ctx.dispatch?.sms_brief_en ||
        `${sensor.name} discharge is ${dropEn} normal. ${degraded ? 'Sensor offline; cause not confirmed remotely. ' : ''}Please notify the municipal water & sanitation section and the ward office and arrange a field visit.`,
    };
    push({ kind: 'gate', actor: 'system', content: `Case synthesised from the hypothesis state (confidence ${Math.round((ctx.dispatch.confidence as number) * 100)}%). HUMAN APPROVAL REQUIRED.`, confidence: Number(ctx.dispatch.confidence) });
    status = 'awaiting_approval';
  }

  // persist
  const d = ctx.dispatch ?? {};
  const caseRef = `MUL-${sensor.id}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
  const recipients = [
    { label: `वडा कार्यालय, ${sensor.village} — खानेपानी हेर्ने कर्मचारी (Ward office — water focal person) · placeholder number`, number: '+9779800000000' },
    { label: 'नगरपालिका खानेपानी तथा सरसफाइ शाखा (Municipal water & sanitation section) · placeholder number', number: '+9779811111111' },
  ];
  const verdict = {
    primary_cause: d.primary_cause,
    ranked_causes: d.ranked_causes ?? [],
    explanation: d.explanation,
    implicated_zone: d.implicated_zone ?? null,
    suggestions: d.recommended_actions ?? [],
    uncertainty: d.uncertainty,
    __models: [...new Set(trace.filter((x) => x.model).map((x) => x.model))],
  };

  push({
    kind: 'done',
    actor: 'system',
    content: `${step} steps · ${toolFailures} tool failure${toolFailures === 1 ? '' : 's'} recovered · 1 human gate · ${meter.promptTokens + meter.completionTokens} tokens · ${costLabel(meter)} · models: ${[...new Set(trace.filter((x) => x.model).map((x) => x.model))].join(' + ')}`,
  });

  await admin.from('escalations').update({
    status,
    error: llmError,
    trace,
    tokens_prompt: meter.promptTokens,
    tokens_completion: meter.completionTokens,
    cost_npr: costNpr(meter),
    steps: step,
    tool_failures: toolFailures,
    confidence: Number(d.confidence) || null,
    degraded,
    gate_status: status === 'awaiting_approval' ? 'pending' : status === 'error' ? 'none' : 'pending',
    gate_action: 'Open a case in the municipal water & sanitation register for the ward office to act on.',
    dispatch: { ...d, case_ref: caseRef, recipients, climate },
    rainfall: ctx.evidence.rainfall ?? null,
    recharge: ctx.evidence.recharge ?? null,
    satellite: ctx.evidence.satellite ?? null,
    factors: ctx.evidence.flow ?? null,
    verdict,
    models_used: verdict.__models,
    completed_at: new Date().toISOString(),
  }).eq('id', escalationId);

  return { status, steps: step, toolFailures, costNpr: costNpr(meter), gate: status === 'awaiting_approval' };
}
