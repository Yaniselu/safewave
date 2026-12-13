/**
 * Categorical slots stepped for a dark surface. Validated with the dataviz palette checker:
 * lightness band, chroma floor, adjacent CVD ΔE ≥ 10.1, normal-vision ΔE ≥ 21.1, contrast ≥ 3:1.
 * Hues are assigned in this fixed order and follow the entity, never its rank.
 */
export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];

export const CATEGORY_ORDER = ['CROWDED_AREA', 'LONG_QUEUE', 'LOST_ITEM', 'INFRASTRUCTURE', 'MEDICAL', 'OTHER'] as const;
export const CATEGORY_SHORT: Record<string, string> = {
  CROWDED_AREA: 'Crowded', LONG_QUEUE: 'Queue', LOST_ITEM: 'Lost item', INFRASTRUCTURE: 'Infrastructure', MEDICAL: 'Medical', OTHER: 'Other',
};
export const CATEGORY_COLOR: Record<string, string> = Object.fromEntries(CATEGORY_ORDER.map((c, i) => [c, SERIES[i]]));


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

/** The single "main series" colour (matches --sw-lime). */
export const LIME = '#d6f33c';


let uid = 0;
/** Unique id for SVG defs (patterns, filters) so two charts on a page never collide. */
export function svgId(prefix: string): string { return `${prefix}-${++uid}`; }

/**
 * Smooth path through points with a monotone cubic (Fritsch–Carlson): no overshoot above the
 * highest sample, so a smoothed density line never suggests a peak that was not measured.
 */
export function smoothPath(pts: [number, number][]): string {
  const n = pts.length;
  const f = (v: number) => v.toFixed(1);
  if (n === 0) return '';
  if (n < 3) return pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])},${f(p[1])}`).join('');
  const dx: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = dx[i] === 0 ? 0 : (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  const t: number[] = new Array(n);
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${f(pts[i][0] + h)},${f(pts[i][1] + t[i] * h)} ${f(pts[i + 1][0] - h)},${f(pts[i + 1][1] - t[i + 1] * h)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
  }
  return d;
}

/** Crowd levels, the same everywhere (live map, heatmap, pulse, zone bars). Highest first. */
export const CROWD_BANDS = [
  { min: 85, key: 'vb', label: 'Very busy', range: '85%+', color: '#ff4d6d' },
  { min: 70, key: 'cr', label: 'Crowded', range: '70–85%', color: '#ff8a3d' },
  { min: 40, key: 'bu', label: 'Busy', range: '40–70%', color: '#ffc93d' },
  { min: 0, key: 'fr', label: 'Free', range: 'under 40%', color: '#2fe09b' },
] as const;
export const crowdBand = (pct: number) => CROWD_BANDS.find((b) => pct >= b.min) ?? CROWD_BANDS[3];
