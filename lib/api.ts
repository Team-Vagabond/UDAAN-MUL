export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!r.ok) {
    const t = await r.text();
    let message = t.slice(0, 200);
    try { message = JSON.parse(t).error ?? message; } catch { /* not JSON */ }
    throw new Error(`${r.status}: ${message}`);
  }
  return r.json();
}

export const fmt = {
  pct(x: number | null | undefined) {
    if (x == null) return '—';
    return `${x > 0 ? '+' : ''}${x.toFixed(1)}%`;
  },
  lmin(x: number | null | undefined) {
    if (x == null) return '—';
    return `${x.toFixed(2)} L/min`;
  },
  date(s: string | null | undefined) {
    if (!s) return '—';
    return new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  },
  day(s: string | null | undefined) {
    if (!s) return '—';
    return new Date(s).toLocaleDateString(undefined, { dateStyle: 'medium' });
  },
};

// Held in memory only: a reload asks again.
let adminKey: string | null = null;

/** For routes guarded by ADMIN_KEY. Asks for the key only if the server wants one, once per page load. */
export async function adminApi<T = any>(path: string, init?: RequestInit): Promise<T> {
  const call = () =>
    api<T>(path, { ...init, headers: { ...(init?.headers ?? {}), ...(adminKey ? { 'x-admin-key': adminKey } : {}) } });
  try {
    return await call();
  } catch (e) {
    if (!(e as Error).message.startsWith('401')) throw e;
    adminKey = window.prompt('Enter the admin key')?.trim() || null;
    if (!adminKey) throw new Error('An admin key is needed for this action.');
    return call();
  }
}
