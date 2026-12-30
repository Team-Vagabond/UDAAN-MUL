import { beforeEach, describe, expect, it, vi } from 'vitest';

let previous: any[] = [];
const send = vi.fn(async (_m: string) => ({ to: 'number ending 1234' }));

vi.mock('./db', () => {
  const q: any = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: previous }) };
  return { admin: { from: () => q } };
});
vi.mock('./sms-gateway', () => ({ SmsError: class extends Error {}, sendTestSms: (m: string) => send(m) }));

const { warnVillage } = await import('./early-warning');
const spring = { id: 'DRC-02', name: 'Gokuleshwar Pandhero' };

beforeEach(() => { previous = []; send.mockClear(); });

describe('automatic warning', () => {
  it('sends one short message', async () => {
    const w = await warnVillage(spring, 22, 't1');
    expect(w.status).toBe('sent');
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].length).toBeLessThanOrEqual(160);
  });

  it('does not send again for the same reading, but does for a new one', async () => {
    previous = [{ metrics: { sms: { status: 'sent', reading_ts: 't1' } } }];
    await warnVillage(spring, 22, 't1');
    expect(send).not.toHaveBeenCalled();
    await warnVillage(spring, 22, 't2');
    expect(send).toHaveBeenCalledOnce();
  });

  it('reports a failed send', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    expect((await warnVillage(spring, 22, 't1')).status).toBe('failed');
  });
});
