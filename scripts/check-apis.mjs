// Read-only check of every external service in .env.local. Never prints a key.
// Run: node scripts/check-apis.mjs
import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const file = new URL('../.env.local', import.meta.url);
if (existsSync(file)) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) process.env[m[1]] ??= m[2].trim().replace(/^["']|["']$/g, '');
  }
} else {
  console.log('NOTE  .env.local not found\n');
}
const e = process.env;
const need = (...names) => {
  const missing = names.filter((n) => !e[n]);
  if (missing.length) throw new Error(`missing ${missing.join(', ')}`);
};

// Some providers echo part of the key in error text, so scrub before printing.
const SECRETS = ['SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_DB_URL', 'LLM_API_KEY', 'LLM_FALLBACK_API_KEY', 'SH_CLIENT_ID', 'SH_CLIENT_SECRET', 'ADMIN_KEY'];
const scrub = (text) =>
  SECRETS.reduce((t, n) => (e[n] ? t.split(e[n]).join('[hidden]') : t), String(text))
    .replace(/\b(sk|nvapi)-[A-Za-z0-9_*-]{6,}/g, '[hidden]');

const get = async (url, init = {}) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r;
};
async function check(name, fn) {
  try {
    console.log(`OK    ${name}: ${await fn()}`);
  } catch (err) {
    const cause = err.cause?.code ? ` (${err.cause.code})` : '';
    console.log(`FAIL  ${name}: ${scrub(err.message)}${cause}`);
  }
}

const spot = 'latitude=29.76&longitude=80.57&daily=precipitation_sum&timezone=Asia%2FKathmandu';
await check('Rainfall history', async () => {
  const j = await (await get(`https://archive-api.open-meteo.com/v1/archive?${spot}&start_date=2020-12-01&end_date=2020-12-31`)).json();
  return `${j.daily.time.length} days`;
});
await check('Rainfall forecast', async () => {
  const j = await (await get(`https://api.open-meteo.com/v1/forecast?${spot}&forecast_days=16`)).json();
  return `${j.daily.time.length} days`;
});
await check('Elevation tiles', async () => {
  const r = await get('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2964/1690.png');
  return `${(await r.arrayBuffer()).byteLength} bytes`;
});
for (const table of ['sensors', 'readings', 'signals', 'escalations', 'messages', 'agent_runs']) {
  await check(`Supabase table ${table}`, async () => {
    need('NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY');
    const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { count, error } = await db.from(table).select('*', { count: 'exact' }).limit(1);
    if (error) throw new Error(error.message);
    return count ? `reachable, ${count} rows` : 'reachable, empty';
  });
}
await check('Copernicus login', async () => {
  need('SH_CLIENT_ID', 'SH_CLIENT_SECRET');
  const r = await get(e.SH_TOKEN_URL || 'https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: e.SH_CLIENT_ID, client_secret: e.SH_CLIENT_SECRET }),
  });
  return (await r.json()).access_token ? 'token received' : 'no token in reply';
});
const providers = [
  ['main', e.LLM_BASE_URL, e.LLM_API_KEY, [...new Set([e.LLM_MODEL_FAST, e.LLM_MODEL_FRONTIER])]],
  ['backup', e.LLM_FALLBACK_BASE_URL, e.LLM_FALLBACK_API_KEY, [e.LLM_FALLBACK_MODEL]],
];
for (const [label, base, key, models] of providers) {
  for (const model of models) {
    await check(`LLM ${label}, ${model || 'no model set'}`, async () => {
      if (!base || !key || !model) throw new Error('not set up in .env.local');
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
      if (/azure/i.test(base)) headers['api-key'] = key;
      const ask = (limit) => get(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Call the ping tool.' }],
          tools: [{ type: 'function', function: { name: 'ping', description: 'Test tool', parameters: { type: 'object', properties: {} } } }],
          tool_choice: 'auto',
          [limit]: 600,
        }),
      });
      let r, limit = 'max_completion_tokens';
      try {
        r = await ask(limit);
      } catch (err) {
        if (!err.message.startsWith('HTTP 400')) throw err;
        limit = 'max_tokens';
        r = await ask(limit);
      }
      const j = await r.json();
      const ok = j.choices?.[0]?.message?.tool_calls?.length;
      return `${ok ? 'tool call works' : 'replied, but WITHOUT a tool call'} (${limit})`;
    });
  }
}
