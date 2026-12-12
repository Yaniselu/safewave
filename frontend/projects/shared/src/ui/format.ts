import { CrowdLevel, Priority } from '../api/models';

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60 ? (m % 60) + 'm ' : ''}ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function clock(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function levelOf(pct: number): CrowdLevel {
  return pct >= 70 ? 'HIGH' : pct >= 40 ? 'MEDIUM' : 'LOW';
}

export const LEVEL_LABEL: Record<CrowdLevel, string> = { LOW: 'Free', MEDIUM: 'Busy', HIGH: 'Very busy' };

/** Continuous green → yellow → red, matching the map gradient. */
export function densityColor(pct: number): string {
  const stops: [number, [number, number, number]][] = [
    [0, [47, 224, 155]], [45, [180, 230, 80]], [60, [255, 201, 61]], [75, [255, 138, 61]], [90, [255, 77, 109]],
  ];
  const p = Math.max(0, Math.min(100, pct));
  for (let i = 1; i < stops.length; i++) {
    if (p <= stops[i][0]) {
      const [a, ca] = stops[i - 1];
      const [b, cb] = stops[i];
      const t = (p - a) / (b - a);
      const c = ca.map((v, k) => Math.round(v + (cb[k] - v) * t));
      return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    }
  }
  return 'rgb(255, 77, 109)';
}

export function priorityClass(p: Priority | null | undefined): string {
  switch (p) {
    case 'CRITICAL': return 'critical';
    case 'HIGH': return 'high';
    case 'MEDIUM': return 'medium';
    default: return 'low';
  }
}

export function compact(n: number): string {
  return n >= 10000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : n.toLocaleString('en-US');
}
