/**
 * Categorical slots stepped for the dark surface (#0c1322). Validated with the dataviz palette checker:
 * lightness band, chroma floor, adjacent CVD ΔE ≥ 10.1, normal-vision ΔE ≥ 21.1, contrast ≥ 3:1.
 * Hues are assigned in this fixed order and follow the entity, never its rank.
 */
export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];

export const CATEGORY_ORDER = ['CROWDED_AREA', 'LONG_QUEUE', 'LOST_ITEM', 'INFRASTRUCTURE', 'MEDICAL', 'OTHER'] as const;
export const CATEGORY_SHORT: Record<string, string> = {
  CROWDED_AREA: 'Crowded', LONG_QUEUE: 'Queue', LOST_ITEM: 'Lost item', INFRASTRUCTURE: 'Infrastructure', MEDICAL: 'Medical', OTHER: 'Other',
};
export const CATEGORY_COLOR: Record<string, string> = Object.fromEntries(CATEGORY_ORDER.map((c, i) => [c, SERIES[i]]));

/** Muted ink for de-emphasised series (context lines). */
export const CONTEXT = 'rgba(148, 170, 210, 0.28)';

export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
export function ticks(max: number, count = 4): number[] {
  return Array.from({ length: count + 1 }, (_, i) => Math.round((max / count) * i * 100) / 100);
}
export function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
