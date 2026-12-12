import type { LngLat, ZoneView } from '../api/models';
import { Projector, inside } from './geo';

/** The festival's walkway network (see tools/build_map_data.py): nodes are [lng, lat]. */
/** An edge may carry a third element: a cost weight (lawn shortcuts are 1.25, slower than a paved path). */
export interface WalkGraph { nodes: LngLat[]; edges: ([number, number] | [number, number, number])[] }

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
  /** Closed areas or walkways the direct path would have crossed; this route goes around them. */
  closedAvoided: string[];
}

/** A closure as the router needs it: a whole zone, or a stretch of walkway. */
export interface RouteClosure { zoneId: string | null; zoneName: string | null; path: LngLat[] | null; reason: string }

/** One turn-by-turn instruction. `meters` is the distance from the start of the route to the manoeuvre. */
export interface RouteStep { kind: 'left' | 'right' | 'slight-left' | 'slight-right' | 'sharp-left' | 'sharp-right' | 'straight' | 'arrive'; text: string; meters: number; at: LngLat }

type XY = [number, number];
interface Edge { a: number; b: number; len: number; w: number; zone: string | null }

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
  /** Edges closed by organisers (index → why), avoided by every route. */
  private blocked = new Map<number, string>();

  constructor(graph: WalkGraph, zones: ZoneView[], center: { lat: number; lng: number }) {
    this.proj = new Projector(center.lat, center.lng);
    this.xy = graph.nodes.map(([lng, lat]) => this.proj.en(lng, lat));
    // Small zones first, so a path through a gate inside the parking counts as the gate.
    this.zoneRings = zones.map((z) => ({ id: z.id, name: z.name, ring: z.polygon.map(([lng, lat]) => this.proj.en(lng, lat)) }))
      .sort((p, q) => z2(p.ring) - z2(q.ring));
    this.edges = graph.edges.map(([a, b, w]) => {
      const [pa, pb] = [this.xy[a], this.xy[b]];
      return { a, b, len: Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), w: w ?? 1, zone: this.zoneAt([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]) };
    });
    this.adj = this.xy.map(() => []);
    this.edges.forEach((e, i) => { this.adj[e.a].push(i); this.adj[e.b].push(i); });
  }

  /** The zone (id) containing a point, if any. */
  zoneAt(p: XY): string | null {
    return this.zoneRings.find((z) => inside(z.ring, p[0], p[1]))?.id ?? null;
  }

  zoneOf(lat: number, lng: number): string | null { return this.zoneAt(this.proj.en(lng, lat)); }

  /**
   * Closed zones and walkways. A walkway stretch blocks every edge that runs along it (within a few
   * metres); a closed zone blocks every edge inside it. Routes then go around, or fail if there is no way.
   */
  setClosures(list: RouteClosure[]) {
    this.blocked = new Map();
    for (const c of list) {
      const label = c.zoneName ?? 'closed walkway';
      if (c.zoneId) this.edges.forEach((e, i) => { if (e.zone === c.zoneId) this.blocked.set(i, label); });
      if (c.path && c.path.length > 1) {
        const line = c.path.map(([lng, lat]) => this.proj.en(lng, lat));
        this.edges.forEach((e, i) => {
          const [a, b] = [this.xy[e.a], this.xy[e.b]];
          const near = [0.2, 0.5, 0.8].every((t) => distToLine([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], line) < 7);
          if (near) this.blocked.set(i, label);
        });
      }
    }
  }

  /** True when any closure is in effect. */
  get hasClosures(): boolean { return this.blocked.size > 0; }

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
    let fastest = this.solve(from, to, density, false);
    if (!fastest) return null;
    if (this.blocked.size) {
      // Which closures would the direct way have crossed? Tells the walker why the route bends.
      const direct = this.solve(from, to, density, false, false);
      fastest = { ...fastest, closedAvoided: direct?.closedAvoided ?? [] };
    }
    if (!avoidCrowds) return fastest;
    const calm = this.solve(from, to, density, true);
    if (!calm) return fastest;
    const extra = calm.meters - fastest.meters;
    // Only detour when it actually avoids a crowd and costs less than ~4 extra minutes.
    const avoids = calm.crowded.length < fastest.crowded.length;
    if (avoids && extra > 1 && extra < 300) {
      return { ...calm, detour: true, extraMeters: Math.round(extra), avoided: fastest.crowded.filter((z) => !calm.crowded.includes(z)), closedAvoided: fastest.closedAvoided };
    }
    return fastest;
  }

  private solve(from: { lat: number; lng: number }, to: { lat: number; lng: number }, density: Map<string, number>, avoid: boolean, closures = true): RouteResult | null {
    if (!this.edges.length) return null;
    const open = (i: number) => !closures || !this.blocked.has(i);
    const s = this.snap(this.proj.en(from.lng, from.lat), open);
    const t = this.snap(this.proj.en(to.lng, to.lat), open);
    if (!s || !t) return null;
    const n = this.xy.length;
    const S = n, T = n + 1;                       // virtual nodes on the snapped edges
    const pos: XY[] = [...this.xy, s.at, t.at];
    const cost = (e: Edge) => e.len * e.w * this.factor(e.zone, density, avoid);
    // Extra adjacency for the virtual nodes: [neighbour, cost, len].
    const extra = new Map<number, [number, number, number][]>();
    const link = (u: number, v: number, c: number, l: number) => {
      if (!extra.has(u)) extra.set(u, []);
      if (!extra.has(v)) extra.set(v, []);
      extra.get(u)!.push([v, c, l]); extra.get(v)!.push([u, c, l]);
    };
    for (const [snap, id] of [[s, S], [t, T]] as const) {
      const e = this.edges[snap.edge];
      const f = e.w * this.factor(e.zone, density, avoid);
      link(id, e.a, snap.t * e.len * f, snap.t * e.len);
      link(id, e.b, (1 - snap.t) * e.len * f, (1 - snap.t) * e.len);
    }
    if (s.edge === t.edge) {
      const e = this.edges[s.edge];
      const l = Math.abs(s.t - t.t) * e.len;
      link(S, T, l * e.w * this.factor(e.zone, density, avoid), l);
    }

    const dist = new Float64Array(n + 2).fill(Infinity);
    const prev = new Int32Array(n + 2).fill(-1);
    const via = new Int32Array(n + 2).fill(-1);   // edge used to reach a node (-1: a virtual link)
    const done = new Uint8Array(n + 2);
    dist[S] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0 || u === T) break;
      done[u] = 1;
      if (u < n) for (const ei of this.adj[u]) {
        if (!open(ei)) continue;
        const e = this.edges[ei];
        const v = e.a === u ? e.b : e.a;
        const d = dist[u] + cost(e);
        if (d < dist[v]) { dist[v] = d; prev[v] = u; via[v] = ei; }
      }
      for (const [v, c] of extra.get(u) ?? []) {
        const d = dist[u] + c;
        if (d < dist[v]) { dist[v] = d; prev[v] = u; via[v] = -1; }
      }
    }
    if (!Number.isFinite(dist[T])) return null;

    const chain: number[] = [];
    const closed = new Set<string>();
    for (let v = T; v >= 0; v = prev[v]) {
      chain.unshift(v);
      const b = via[v] >= 0 ? this.blocked.get(via[v]) : undefined;
      if (b) closed.add(b);
    }
    for (const sn of [s, t]) { const b = this.blocked.get(sn.edge); if (b) closed.add(b); }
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
      via: [...new Set(zonesSeen)], crowded: [...crowded], detour: false, extraMeters: 0, avoided: [], closedAvoided: [...closed],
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
  private snap(p: XY, open: (i: number) => boolean = () => true): { edge: number; t: number; at: XY } | null {
    let best = { edge: -1, t: 0, at: this.xy[this.edges[0].a], d: Infinity };
    this.edges.forEach((e, i) => {
      if (!open(i)) return;
      const [a, b] = [this.xy[e.a], this.xy[e.b]];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
      const at: XY = [a[0] + t * dx, a[1] + t * dy];
      const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
      if (d < best.d) best = { edge: i, t, at, d };
    });
    return best.edge < 0 ? null : best;
  }
}

function distToLine(p: XY, line: XY[]): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
  }
  return best;
}

/** Compass bearing (degrees clockwise from north) from a to b. */
export function bearing(a: LngLat, b: LngLat): number {
  const k = Math.cos((a[1] * Math.PI) / 180);
  const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

function metersBetween(a: LngLat, b: LngLat): number {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[0] - a[0]) * k, b[1] - a[1]) * 111_320;
}

/**
 * Turn-by-turn instructions for a route polyline. Short wiggles (< 25° or < 6 m) are folded into
 * the leg before them, so the walker only hears about real turns.
 */
export function routeSteps(points: LngLat[], destination: string): RouteStep[] {
  if (points.length < 2) return [{ kind: 'arrive', text: `You have arrived at ${destination}`, meters: 0, at: points[0] }];
  const legs: { from: LngLat; to: LngLat; len: number; brg: number; start: number }[] = [];
  let walked = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = metersBetween(points[i], points[i + 1]);
    if (len < 0.5) continue;
    const brg = bearing(points[i], points[i + 1]);
    const last = legs[legs.length - 1];
    if (last && (len < 6 || Math.abs(turn(last.brg, brg)) < 25)) {
      last.to = points[i + 1];
      last.len += len;
      last.brg = bearing(last.from, last.to);
    } else {
      legs.push({ from: points[i], to: points[i + 1], len, brg, start: walked });
    }
    walked += len;
  }
  const steps: RouteStep[] = [];
  for (let i = 1; i < legs.length; i++) {
    const a = turn(legs[i - 1].brg, legs[i].brg);
    const abs = Math.abs(a), side = a < 0 ? 'left' : 'right';
    const kind = (abs < 25 ? 'straight' : abs < 50 ? `slight-${side}` : abs < 130 ? side : `sharp-${side}`) as RouteStep['kind'];
    const text = kind === 'straight' ? 'Continue straight' : kind.startsWith('slight') ? `Bear ${side}` : kind.startsWith('sharp') ? `Sharp ${side}` : `Turn ${side}`;
    steps.push({ kind, text, meters: Math.round(legs[i].start), at: legs[i].from });
  }
  steps.push({ kind: 'arrive', text: `Arrive at ${destination}`, meters: Math.round(walked), at: points[points.length - 1] });
  return steps;
}

/** Signed turn from one bearing to the next, in degrees (negative = left). */
function turn(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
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
