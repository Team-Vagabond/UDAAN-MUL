// Sends one test SMS through textbee, which uses your own Android phone and SIM.
// The recipient comes only from the server's settings, never from the browser.
import { env } from './env';

export class SmsError extends Error {}

export const smsConfigured = () => !!(env.textbeeApiKey && env.textbeeDeviceId && env.smsTestNumber);

/** Resolves when textbee accepts the message. That is not proof of delivery. */
export async function sendTestSms(message: string): Promise<{ to: string }> {
  if (!smsConfigured()) throw new SmsError('SMS is not set up on this server.');
  const r = await fetch(`https://api.textbee.dev/api/v1/gateway/devices/${env.textbeeDeviceId}/send-sms`, {
    method: 'POST',
    headers: { 'x-api-key': env.textbeeApiKey!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipients: [env.smsTestNumber], message }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new SmsError(`textbee refused the message (HTTP ${r.status}).`);
  return { to: `number ending ${env.smsTestNumber!.slice(-4)}` };
}
