import type { LngLat } from '../api/models';

/**
 * Local metric projection around the festival centre (equirectangular, accurate to well under
 * a metre across a few kilometres). East → +x, north → -z, height → +y (three.js is Y-up).
 */
export class Projector {
  private readonly kx: number;
  private readonly ky = 110_540;

  constructor(readonly lat0: number, readonly lng0: number) {
    this.kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  }

  /** Metres east / north of the centre, for THREE.Shape (later rotated flat). */
  en(lng: number, lat: number): [number, number] {
    return [(lng - this.lng0) * this.kx, (lat - this.lat0) * this.ky];
  }

  /** World position on the ground plane. */
  xz(lng: number, lat: number): [number, number] {
    const [e, n] = this.en(lng, lat);
    return [e, -n];
  }

  lngLat(x: number, z: number): { lat: number; lng: number } {
    return { lng: x / this.kx + this.lng0, lat: -z / this.ky + this.lat0 };
  }
}

export function closeRing(r: LngLat[]): LngLat[] {
  if (!r.length) return r;
  const [a, b] = [r[0], r[r.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? r : [...r, a];
}

/** Point-in-polygon on 2D [x, y] rings (even-odd rule). */
export function inside(ring: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Shoelace area in m² of an [e, n] ring. */
export function area(ring: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

export function bbox(ring: readonly (readonly [number, number])[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** Deterministic PRNG (mulberry32): the same festival always gets the same trees, tents and crowd. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Random points inside a ring, using rejection sampling in its bounding box. */
export function scatter(ring: readonly (readonly [number, number])[], count: number, rand: () => number, margin = 0): [number, number][] {
  const b = bbox(ring);
  const out: [number, number][] = [];
  let guard = count * 30;
  while (out.length < count && guard-- > 0) {
    const x = b.minX + margin + rand() * (b.maxX - b.minX - margin * 2);
    const y = b.minY + margin + rand() * (b.maxY - b.minY - margin * 2);
    if (inside(ring, x, y)) out.push([x, y]);
  }
  return out;
}

/** Crowd density → colour (green → yellow → red), shared with the legend and zone chips. */
const RAMP: [number, [number, number, number]][] = [
  [0, [47, 224, 155]], [45, [180, 230, 80]], [60, [255, 201, 61]], [75, [255, 138, 61]], [90, [255, 77, 109]], [100, [255, 40, 90]],
];
export function densityRgb(d: number): [number, number, number] {
  const v = Math.max(0, Math.min(100, d));
  for (let i = 1; i < RAMP.length; i++) {
    const [p1, c1] = RAMP[i];
    const [p0, c0] = RAMP[i - 1];
    if (v <= p1) {
      const t = (v - p0) / (p1 - p0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return RAMP[RAMP.length - 1][1];
}
export function densityHex(d: number): number {
  const [r, g, b] = densityRgb(d);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}
