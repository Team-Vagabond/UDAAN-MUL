import { timingSafeEqual } from 'node:crypto';
import { bad } from './http';

/**
 * Guards routes that delete data, spend LLM credit or change records.
 * Returns a response to send back when the request must be refused, else null.
 * With no ADMIN_KEY set, everything guarded is refused.
 */
export function requireAdmin(req: Request): Response | null {
  // For demos on your own computer. Ignored on Vercel, so a public link stays protected.
  if (process.env.DEMO_NO_KEY === '1' && !process.env.VERCEL) return null;
  const expected = process.env.ADMIN_KEY;
  if (!expected) return bad('ADMIN_KEY is not set on the server, so this action is disabled.', 503);
  const given = Buffer.from(req.headers.get('x-admin-key') ?? '');
  const want = Buffer.from(expected);
  if (given.length === want.length && timingSafeEqual(given, want)) return null;
  return bad('Wrong or missing admin key.', 401);
}
