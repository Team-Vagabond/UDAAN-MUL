import { env } from '../env';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
  [extra: string]: unknown; // provider-specific fields, passed back unchanged
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type ProviderName = 'main' | 'backup';

export interface ChatResult {
  message: ChatMessage;
  finishReason: string;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  model: string;
  provider: ProviderName;
  /** Why the main provider was abandoned, set only on the call that switched. */
  switchedBecause?: string;
}

/** Keep one per investigation: once on the backup, it stays there. */
export interface ChatSession {
  useBackup?: boolean;
}

interface Provider {
  name: ProviderName;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const limits = {
  timeoutMs: 60_000,
  minGapMs: 1500, // keeps us under 40 requests a minute
  retryWaitsMs: [3000, 8000, 20_000],
  maxRetryAfterMs: 60_000,
};

// Which token-limit field each provider accepts, learned from its first 400.
const tokenField = new Map<string, 'max_completion_tokens' | 'max_tokens'>();

let lastCallAt = 0;
let queue: Promise<void> = Promise.resolve();

function pace(): Promise<void> {
  queue = queue.then(async () => {
    const wait = lastCallAt + limits.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
  });
  return queue;
}

class LlmError extends Error {}

interface ChatOptions {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  toolChoice?: 'auto' | 'none' | 'required';
  maxTokens?: number;
  temperature?: number;
  responseFormat?: 'json_object';
  session?: ChatSession;
}

export async function chat(opts: ChatOptions): Promise<ChatResult> {
  const backupReady = !!(env.llmFallbackBaseUrl && env.llmFallbackApiKey && env.llmFallbackModel);
  const backup = (): Provider => ({
    name: 'backup',
    baseUrl: env.llmFallbackBaseUrl,
    apiKey: env.llmFallbackApiKey,
    model: env.llmFallbackModel,
  });

  if (opts.session?.useBackup && backupReady) return call(backup(), opts);

  try {
    return await call({ name: 'main', baseUrl: env.llmBaseUrl, apiKey: env.llmApiKey, model: opts.model }, opts);
  } catch (mainError) {
    if (!backupReady) throw mainError;
    const reason = (mainError as Error).message;
    if (opts.session) opts.session.useBackup = true;
    try {
      return { ...(await call(backup(), opts)), switchedBecause: reason };
    } catch (backupError) {
      throw new Error(`both LLM providers failed. Main: ${reason} · Backup: ${(backupError as Error).message}`);
    }
  }
}

async function call(p: Provider, opts: ChatOptions): Promise<ChatResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${p.apiKey}`,
  };
  if (/azure/i.test(p.baseUrl)) headers['api-key'] = p.apiKey;

  // Extra message fields belong to the provider that produced them.
  const messages = p.name === 'main' ? opts.messages : opts.messages.map(standardFields);

  let retries = 0;
  for (;;) {
    const field = tokenField.get(p.baseUrl) ?? 'max_completion_tokens';
    const body: Record<string, unknown> = { model: p.model, messages, [field]: opts.maxTokens ?? 1200 };
    if (opts.responseFormat) body.response_format = { type: opts.responseFormat };
    if (opts.tools?.length) {
      body.tools = opts.tools;
      body.tool_choice = opts.toolChoice ?? 'auto';
    }
    // some models (gpt-5.x, o-series) only allow the default temperature
    if (opts.temperature != null && !/^(gpt-5|o\d)/i.test(p.model)) body.temperature = opts.temperature;

    await pace();
    let status = 0;
    let detail = '';
    let retryAfter = 0;
    try {
      const r = await fetch(`${p.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(limits.timeoutMs),
      });
      if (r.ok) {
        const j = await r.json();
        const choice = j.choices?.[0];
        if (!choice) throw new LlmError('LLM returned no choices');
        return {
          message: normalizeMessage(choice.message),
          finishReason: choice.finish_reason ?? 'stop',
          usage: j.usage,
          model: j.model ?? p.model,
          provider: p.name,
        };
      }
      status = r.status;
      detail = (await r.text()).slice(0, 300);
      retryAfter = Number(r.headers.get('retry-after')) || 0;
    } catch (e) {
      if (e instanceof LlmError) throw e;
      detail = (e as Error).message; // network error or timeout: worth retrying
    }

    if (status === 400 && field === 'max_completion_tokens' && /max_completion_tokens|max_tokens/.test(detail)) {
      tokenField.set(p.baseUrl, 'max_tokens');
      continue;
    }
    const retryable = status === 0 || status === 429 || status >= 500;
    if (!retryable || retries >= limits.retryWaitsMs.length) {
      throw new LlmError(`LLM ${status || 'network'}: ${detail}`);
    }
    const wait = retryAfter ? Math.min(retryAfter * 1000, limits.maxRetryAfterMs) : limits.retryWaitsMs[retries];
    retries++;
    await sleep(wait);
  }
}

function standardFields(m: ChatMessage): ChatMessage {
  const out: ChatMessage = { role: m.role, content: m.content };
  if (m.tool_calls) out.tool_calls = m.tool_calls;
  if (m.tool_call_id) out.tool_call_id = m.tool_call_id;
  if (m.name) out.name = m.name;
  return out;
}

function normalizeMessage(m: Record<string, unknown>): ChatMessage {
  const out: ChatMessage = { ...m, role: 'assistant', content: (m.content as string) ?? null };
  if (!(m.tool_calls as ToolCall[] | undefined)?.length) delete out.tool_calls;
  return out;
}

export function sleep(ms: number) {
  return new Promise<void>((res) => setTimeout(res, ms));
}
