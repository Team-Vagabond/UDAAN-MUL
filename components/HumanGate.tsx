'use client';
import { useState } from 'react';
import { adminApi } from '@/lib/api';
import { Button } from '@/components/ui';

export function HumanGate({
  escalationId,
  action,
  onDone,
}: {
  escalationId: string;
  action: string;
  dispatch?: any;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function accept() {
    setBusy(true);
    setError('');
    await adminApi(`/api/escalations/${escalationId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'approve', by: 'municipal water desk' }),
    }).catch((e) => setError(e.message));
    await onDone();
    setBusy(false);
  }

  return (
    <div className="surface p-5 sm:p-7">
      <h2 className="h-title">Your decision</h2>
      <p className="mt-2 measure">The agent has finished its investigation. It files nothing on its own: a person must accept it.</p>
      <p className="mt-2 text-[var(--ink-2)] measure">{action}</p>

      <div className="mt-4">
        <Button variant="primary" disabled={busy} onClick={accept}>
          {busy ? 'Filing case…' : 'Accept & file case'}
        </Button>
        {error && <p role="alert" className="mt-2 text-[0.83rem] text-[var(--alert)]">{error}</p>}
      </div>
    </div>
  );
}

export function Outbox({ caseRef }: { messages?: any[]; caseRef?: string }) {
  return (
    <div className="surface p-5 sm:p-7">
      <h2 className="h-title text-[var(--field)]">Case filed{caseRef ? `: ${caseRef}` : ''}</h2>
      <p className="mt-2 measure text-[var(--ink-2)]">
        Accepted by the municipal water &amp; sanitation desk and opened in the case register.
        Monitoring of this spring continues.
      </p>
    </div>
  );
}
