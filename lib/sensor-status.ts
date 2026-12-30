export interface MapSensor {
  id: string;
  name: string;
  village: string;
  lat: number;
  lng: number;
  elevation_m: number;
  active: boolean;
  current_flow_lpm: number | null;
  anomaly_pct: number | null;
  spark?: number[];
  signal?: { kind: string; decision: string; severity: string; metrics?: { sms?: { body?: string; sent_at?: string; to?: string } } } | null;
  escalation?: { id: string; status: string } | null;
}

export type SensorStatus = 'escalated' | 'warned' | 'watching' | 'healthy' | 'inactive';

export function statusOf(s: MapSensor): SensorStatus {
  if (!s.active) return 'inactive';
  if (s.escalation) return 'escalated';
  if (s.signal?.decision === 'warned') return 'warned';
  if (s.signal?.decision === 'watching') return 'watching';
  return 'healthy';
}

export const STATUS_COLOR: Record<SensorStatus, string> = {
  escalated: '#a3224a',
  warned: '#d9631e',
  watching: '#e0a526',
  healthy: '#17647a',
  inactive: '#91a5a5',
};

export const STATUS_LABEL: Record<SensorStatus, string> = {
  escalated: 'case open',
  warned: 'SMS sent automatically',
  watching: 'watching',
  healthy: 'normal',
  inactive: 'not reporting',
};

/** Flow against usual, in words. */
export function flowLine(pct: number | null | undefined): string | null {
  if (pct == null) return null;
  if (pct < -8) return `${Math.abs(Math.round(pct))}% below usual`;
  if (pct > 8) return `${Math.round(pct)}% above usual`;
  return 'About usual';
}
