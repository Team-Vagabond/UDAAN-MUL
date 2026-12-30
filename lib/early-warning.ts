// The automatic warning to villagers. No person approves it, so the rules that
// trigger it are fixed (lib/stats.ts) and the words come from this template.
import { admin } from './db';
import { sendTestSms, SmsError } from './sms-gateway';

export interface Warning {
  status: 'sent' | 'failed';
  body: string;
  reading_ts: string;
  sent_at?: string;
  to?: string;
  reason?: string;
}

export const warningText = (spring: string, below: number) =>
  `Low water at ${spring}. Flow is ${below}% below usual. Save drinking water.`;

/** One SMS per new reading: checking the same reading again sends nothing. */
export async function warnVillage(
  sensor: { id: string; name: string },
  below: number,
  readingTs: string,
): Promise<Warning> {
  const { data } = await admin
    .from('signals').select('metrics')
    .eq('sensor_id', sensor.id).eq('decision', 'warned')
    .order('detected_at', { ascending: false }).limit(1);
  const last = data?.[0]?.metrics?.sms as Warning | undefined;
  if (last?.status === 'sent' && last.reading_ts === readingTs) return last;

  // the demo has one test phone; real use needs the ward's list for each spring
  const body = warningText(sensor.name, below);
  try {
    const { to } = await sendTestSms(`TEST. ${body}`);
    return { status: 'sent', body, reading_ts: readingTs, sent_at: new Date().toISOString(), to };
  } catch (e) {
    const reason = e instanceof SmsError ? e.message : 'The SMS service could not be reached.';
    return { status: 'failed', body, reading_ts: readingTs, reason };
  }
}
