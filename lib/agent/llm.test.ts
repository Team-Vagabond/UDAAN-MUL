import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chat, limits } from './llm';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const ok = (message: object = { content: 'hi' }) => reply(200, { choices: [{ message }] });
const fetchMock = vi.fn();
const ask = () => chat({ model: 'm', messages: [{ role: 'user', content: 'x' }] });
const sentBody = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body);

beforeEach(() => {
  Object.assign(limits, { minGapMs: 0, retryWaitsMs: [1, 1, 1] });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LLM_BASE_URL', 'https://main.test/v1');
  vi.stubEnv('LLM_API_KEY', 'k');
  vi.stubEnv('LLM_FALLBACK_BASE_URL', '');
});
afterEach(() => { fetchMock.mockReset(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const withBackup = () => {
  vi.stubEnv('LLM_FALLBACK_BASE_URL', 'https://backup.test/v1');
  vi.stubEnv('LLM_FALLBACK_API_KEY', 'b');
  vi.stubEnv('LLM_FALLBACK_MODEL', 'bm');
};

describe('chat', () => {
  it('sends only the bearer header and keeps extra message fields', async () => {
    fetchMock.mockResolvedValueOnce(ok({ content: null, reasoning_content: 'why' }));
    const r = await ask();
    expect(fetchMock.mock.calls[0][1].headers['api-key']).toBeUndefined();
    expect(r.message.reasoning_content).toBe('why');
  });

  it('does not retry a rejected key', async () => {
    fetchMock.mockResolvedValue(reply(401, { error: 'no' }));
    await expect(ask()).rejects.toThrow('LLM 401');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a busy service', async () => {
    fetchMock.mockResolvedValueOnce(reply(429, {})).mockResolvedValueOnce(ok());
    await ask();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('switches to max_tokens and remembers it', async () => {
    vi.stubEnv('LLM_BASE_URL', 'https://old.test/v1');
    fetchMock.mockResolvedValueOnce(reply(400, { error: 'max_completion_tokens unsupported' })).mockImplementation(async () => ok());
    await ask();
    await ask();
    expect(sentBody(1).max_tokens).toBe(1200);
    expect(sentBody(2).max_tokens).toBe(1200);
  });

  it('moves to the backup and stays there for the session', async () => {
    withBackup();
    fetchMock.mockResolvedValueOnce(reply(410, {})).mockImplementation(async () => ok());
    const session = {};
    const first = await chat({ model: 'm', messages: [{ role: 'assistant', content: '', reasoning_content: 'x' }], session });
    const second = await chat({ model: 'm', messages: [], session });
    expect([first.provider, second.provider]).toEqual(['backup', 'backup']);
    expect(first.switchedBecause).toContain('410');
    expect(sentBody(1).messages[0].reasoning_content).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('says so when both providers fail', async () => {
    withBackup();
    fetchMock.mockImplementation(async () => reply(403, {}));
    await expect(ask()).rejects.toThrow('both LLM providers failed');
  });
});
