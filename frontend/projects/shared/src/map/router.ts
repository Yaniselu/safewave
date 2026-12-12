import type { LngLat, ZoneView } from '../api/models';
import { Projector, inside } from './geo';

/** The festival's walkway network (see tools/build_map_data.py): nodes are [lng, lat]. */
export interface WalkGraph { nodes: LngLat[]; edges: [number, number][] }

export interface RouteResult {
  /** The path to draw, from the start to the destination, as [lng, lat]. */
  points: LngLat[];
  meters: number;
  minutes: number;
  /** Zones the route passes through, in order (names), for "via …" text. */
  via: string[];
  /** Busy zones (≥ 70 %) the route still crosses. */
  crowded: string[];
  /** True when the shortest path was crowded and this route goes around it. */
  detour: boolean;
  /** Extra metres walked to avoid crowds (0 when no detour). */
  extraMeters: number;
  /** Busy zones the shortest path would have crossed and this route avoids. */
  avoided: string[];
}

type XY = [number, number];
interface Edge { a: number; b: number; len: number; zone: string | null }

const WALK_MPS = 1.25;            // relaxed festival walking pace
const OFF_PATH_FACTOR = 1.25;      // walking across grass or a crowd to reach the path

/**
 * Shortest-path routing on the walkway graph. Plain Dijkstra (the graph has ~100 nodes), with
 * edge costs that grow with the live crowd density of the zone an edge runs through, so a route
 * goes around a packed stage when there is a reasonable way round. Runs fully on the device.
 */
export class WalkRouter {
  private readonly proj: Projector;
  private readonly xy: XY[];
  private readonly edges: Edge[];
  private readonly adj: number[][];
  private readonly zoneRings: { id: string; name: string; ring: XY[] }[];

  constructor(graph: WalkGraph, zones: ZoneView[], center: { lat: number; lng: number }) {
    this.proj = new Projector(center.lat, center.lng);
    this.xy = graph.nodes.map(([lng, lat]) => this.proj.en(lng, lat));
    // Small zones first, so a path through a gate inside the parking counts as the gate.
    this.zoneRings = zones.map((z) => ({ id: z.id, name: z.name, ring: z.polygon.map(([lng, lat]) => this.proj.en(lng, lat)) }))
      .sort((p, q) => z2(p.ring) - z2(q.ring));
    this.edges = graph.edges.map(([a, b]) => {
      const [pa, pb] = [this.xy[a], this.xy[b]];
      return { a, b, len: Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), zone: this.zoneAt([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]) };
    });
    this.adj = this.xy.map(() => []);
    this.edges.forEach((e, i) => { this.adj[e.a].push(i); this.adj[e.b].push(i); });
  }

  /** The zone (id) containing a point, if any. */
  zoneAt(p: XY): string | null {
    return this.zoneRings.find((z) => inside(z.ring, p[0], p[1]))?.id ?? null;
  }

  zoneOf(lat: number, lng: number): string | null { return this.zoneAt(this.proj.en(lng, lat)); }

  /** Metres between two points (straight line). */
  distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const [p, q] = [this.proj.en(a.lng, a.lat), this.proj.en(b.lng, b.lat)];
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  }

  /**
   * Route from → to. `density` maps zone id → crowd % (0–100). With `avoidCrowds`, busy zones
   * cost more; the result says whether that changed the route and how many metres it added.
   */
  route(from: { lat: number; lng: number }, to: { lat: number; lng: number }, density: Map<string, number>, avoidCrowds = true): RouteResult | null {
    const fastest = this.solve(from, to, density, false);
    if (!fastest) return null;
    if (!avoidCrowds) return fastest;
    const calm = this.solve(from, to, density, true);
    if (!calm) return fastest;
    const extra = calm.meters - fastest.meters;
    // Only detour when it actually avoids a crowd and costs less than ~4 extra minutes.
    const avoids = calm.crowded.length < fastest.crowded.length;
    if (avoids && extra > 1 && extra < 300) return { ...calm, detour: true, extraMeters: Math.round(extra), avoided: fastest.crowded.filter((z) => !calm.crowded.includes(z)) };
    return fastest;
  }

  private solve(from: { lat: number; lng: number }, to: { lat: number; lng: number }, density: Map<string, number>, avoid: boolean): RouteResult | null {
    if (!this.edges.length) return null;
    const s = this.snap(this.proj.en(from.lng, from.lat));
    const t = this.snap(this.proj.en(to.lng, to.lat));
    const n = this.xy.length;
    const S = n, T = n + 1;                       // virtual nodes on the snapped edges
    const pos: XY[] = [...this.xy, s.at, t.at];
    const cost = (e: Edge) => e.len * this.factor(e.zone, density, avoid);
    // Extra adjacency for the virtual nodes: [neighbour, cost, len].
    const extra = new Map<number, [number, number, number][]>();
    const link = (u: number, v: number, c: number, l: number) => {
      if (!extra.has(u)) extra.set(u, []);
      if (!extra.has(v)) extra.set(v, []);
      extra.get(u)!.push([v, c, l]); extra.get(v)!.push([u, c, l]);
    };
    for (const [snap, id] of [[s, S], [t, T]] as const) {
      const e = this.edges[snap.edge];
      const f = this.factor(e.zone, density, avoid);
      link(id, e.a, snap.t * e.len * f, snap.t * e.len);
      link(id, e.b, (1 - snap.t) * e.len * f, (1 - snap.t) * e.len);
    }
    if (s.edge === t.edge) {
      const e = this.edges[s.edge];
      const l = Math.abs(s.t - t.t) * e.len;
      link(S, T, l * this.factor(e.zone, density, avoid), l);
    }

    const dist = new Float64Array(n + 2).fill(Infinity);
    const prev = new Int32Array(n + 2).fill(-1);
    const done = new Uint8Array(n + 2);
    dist[S] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0 || u === T) break;
      done[u] = 1;
      if (u < n) for (const ei of this.adj[u]) {
        const e = this.edges[ei];
        const v = e.a === u ? e.b : e.a;
        const d = dist[u] + cost(e);
        if (d < dist[v]) { dist[v] = d; prev[v] = u; }
      }
      for (const [v, c] of extra.get(u) ?? []) {
        const d = dist[u] + c;
        if (d < dist[v]) { dist[v] = d; prev[v] = u; }
      }
    }
    if (!Number.isFinite(dist[T])) return null;

    const chain: number[] = [];
    for (let v = T; v >= 0; v = prev[v]) chain.unshift(v);
    const pts: XY[] = [this.proj.en(from.lng, from.lat), ...chain.map((i) => pos[i]), this.proj.en(to.lng, to.lat)];
    // Length and time along the path; the bits off the path (to and from it) walk a bit slower.
    let meters = 0, seconds = 0;
    const zonesSeen: string[] = [];
    const crowded = new Set<string>();
    for (let i = 0; i < pts.length - 1; i++) {
      const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (l < 0.01) continue;
      const off = i === 0 || i === pts.length - 2;
      const z = this.zoneAt([(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]);
      const d = z ? density.get(z) ?? 0 : 0;
      meters += l;
      seconds += (l * (off ? OFF_PATH_FACTOR : 1)) / (WALK_MPS * speedFactor(d));
      if (z) {
        const name = this.zoneRings.find((r) => r.id === z)!.name;
        if (zonesSeen[zonesSeen.length - 1] !== name) zonesSeen.push(name);
        if (d >= 70 && !off) crowded.add(name);
      }
    }
    const points = dedupe(pts).map(([x, y]) => {
      const { lng, lat } = this.proj.lngLat(x, -y);
      return [lng, lat] as LngLat;
    });
    return {
      points, meters: Math.round(meters), minutes: Math.max(1, Math.round(seconds / 60)),
      via: [...new Set(zonesSeen)], crowded: [...crowded], detour: false, extraMeters: 0, avoided: [],
    };
  }

  /** Cost multiplier for walking through a zone at a given density. */
  private factor(zone: string | null, density: Map<string, number>, avoid: boolean): number {
    if (!zone) return 1;
    const d = density.get(zone) ?? 0;
    const slow = 1 / speedFactor(d);               // packed zones are slower to cross anyway
    if (!avoid) return slow;
    return slow * (d >= 85 ? 4 : d >= 70 ? 2.2 : d >= 50 ? 1.25 : 1);
  }

  /** Nearest point on the network: edge index and position along it (0 = a, 1 = b). */
  private snap(p: XY): { edge: number; t: number; at: XY } {
    let best = { edge: 0, t: 0, at: this.xy[this.edges[0].a], d: Infinity };
    this.edges.forEach((e, i) => {
      const [a, b] = [this.xy[e.a], this.xy[e.b]];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
      const at: XY = [a[0] + t * dx, a[1] + t * dy];
      const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
      if (d < best.d) best = { edge: i, t, at, d };
    });
    return best;
  }
}

/** Walking speed relative to an empty path, by crowd density. */
function speedFactor(d: number): number {
  return d >= 90 ? 0.35 : d >= 80 ? 0.5 : d >= 70 ? 0.65 : d >= 50 ? 0.85 : 1;
}

function z2(ring: XY[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

function dedupe(pts: XY[]): XY[] {
  return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.3);
}

const WALK_URL = 'assets/maps/costinesti-walkways.json';
let walk: Promise<WalkGraph> | null = null;
/** Loads the walkway network once (a small static file shipped with the app). */
export const loadWalkGraph = (): Promise<WalkGraph> =>
  (walk ??= fetch(new URL(WALK_URL, document.baseURI)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .catch((e) => { walk = null; throw e; }));
