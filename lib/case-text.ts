// Plain words for case statuses and causes, shared by the case pages.
export const CASE_STATUS: Record<string, string> = {
  queued: 'Agent is working',
  investigating: 'Agent is working',
  awaiting_approval: 'Waiting for a decision',
  dispatched: 'Filed',
  rejected: 'Rejected',
  needs_more: 'Needs more evidence',
  error: 'Could not finish',
  complete: 'Complete',
};

export const statusColor = (status: string) =>
  status === 'dispatched' ? 'var(--field)'
  : status === 'error' || status === 'rejected' ? 'var(--alert)'
  : status === 'awaiting_approval' || status === 'needs_more' ? 'var(--watch)'
  : 'var(--water)';

export const causeText = (cause: string) =>
  cause.trim().toLowerCase() === 'unclear' ? 'Cause not clear yet' : cause.charAt(0).toUpperCase() + cause.slice(1);
