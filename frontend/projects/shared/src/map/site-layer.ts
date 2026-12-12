import * as THREE from 'three';
import maplibregl, { type CustomLayerInterface, type CustomRenderMethodInput, type Map as MlMap } from 'maplibre-gl';

/**
 * The festival grounds in real 3D (three.js inside MapLibre), built from `costinesti-scene.json`
 * (tools/build_site.py): textured ground at true scale, every stall, stage and ride as lit geometry,
 * and instanced models for trees, planets, domes, tents, cars, lamps, tables and the rest.
 * Coordinates are local metres (x east, y north, z up) from `origin`.
 */
export interface SiteScene {
  origin: [number, number];
  groundTypes: string[];
  pal: string[];
  ground: (number | number[])[][];
  prisms: (number | number[])[][];
  inst: Record<string, number[][]>;
}

type Rings = number[][];
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Shared GL state of the two layers (ground under the crowd layers, objects above). */
class SiteGL {
  renderer?: THREE.WebGLRenderer;
  users = 0;
  attach(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    if (!this.renderer) {
      this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
      this.renderer.autoClear = false;
    }
    this.users++;
    return this.renderer;
  }
  detach() {
    if (--this.users <= 0) { this.renderer?.dispose(); this.renderer = undefined; }
  }
}

abstract class SiteLayerBase implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  protected readonly scene = new THREE.Scene();
  protected readonly camera = new THREE.Camera();
  protected readonly model: THREE.Matrix4;
  protected map?: MlMap;
  private renderer?: THREE.WebGLRenderer;

  constructor(readonly id: string, protected readonly data: SiteScene, private readonly shared: SiteGL, protected readonly minZoom: number) {
    const o = maplibregl.MercatorCoordinate.fromLngLat({ lng: data.origin[0], lat: data.origin[1] }, 0);
    const s = o.meterInMercatorCoordinateUnits();
    this.model = new THREE.Matrix4().makeTranslation(o.x, o.y, o.z).scale(v3(s, -s, s));
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = this.shared.attach(map, gl);
    this.build();
  }

  onRemove() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      mats.forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); });
    });
    this.shared.detach();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    if (!this.renderer || !this.map || this.map.getZoom() < this.minZoom) return;
    this.camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(this.model);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }

  protected abstract build(): void;

  protected color(i: number) { return new THREE.Color(this.data.pal[i] ?? '#888888'); }
}

// ───────────────────────────────────────────── ground

/** Repeating canvas textures, sized in metres so paving, planks and turf read at true scale. */
function texture(kind: string): { tex: THREE.CanvasTexture; metres: number } {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const shade = (hex: string, k: number) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  const speckle = (base: string, n: number, size: number, spread: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(base, 1 + (rnd() - 0.5) * spread);
      g.fillRect(rnd() * S, rnd() * S, size * (0.5 + rnd()), size * (0.5 + rnd()));
    }
  };
  let metres = 4;
  switch (kind) {
    case 'grass': case 'camp': {
      const base = kind === 'grass' ? '#1f3d28' : '#1b3523';
      g.fillStyle = base; g.fillRect(0, 0, S, S);
      speckle(base, 2600, 2, 0.5);
      g.lineWidth = 1;
      for (let i = 0; i < 900; i++) {               // blades
        const x = rnd() * S, y = rnd() * S;
        g.strokeStyle = shade(base, 0.75 + rnd() * 0.7);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, y - 2 - rnd() * 4); g.stroke();
      }
      metres = 5; break;
    }
    case 'path': {                                    // running-bond concrete pavers, 24 × 12 cm
      g.fillStyle = '#3a3329'; g.fillRect(0, 0, S, S);
      const bw = 32, bh = 16;
      for (let r = 0; r < S / bh; r++) {
        for (let q = -1; q < S / bw + 1; q++) {
          const x = q * bw + (r % 2 ? bw / 2 : 0);
          g.fillStyle = shade('#5a5042', 0.85 + rnd() * 0.3);
          g.fillRect(x + 1, r * bh + 1, bw - 2, bh - 2);
        }
      }
      speckle('#5a5042', 700, 1.5, 0.4);
      metres = 2; break;
    }
    case 'plaza': {                                   // 50 cm stone slabs
      g.fillStyle = '#3e372c'; g.fillRect(0, 0, S, S);
      for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) {
        g.fillStyle = shade('#665a46', 0.85 + rnd() * 0.3);
        g.fillRect(q * 64 + 1.5, r * 64 + 1.5, 61, 61);
      }
      speckle('#665a46', 900, 1.5, 0.35);
      metres = 2; break;
    }
    case 'terrace': {                                 // wooden deck boards, 15 cm
      g.fillStyle = '#2f271e'; g.fillRect(0, 0, S, S);
      for (let r = 0; r < S / 16; r++) {
        let x = -rnd() * 120;
        while (x < S) {
          const len = 90 + rnd() * 120;
          g.fillStyle = shade('#5b4632', 0.8 + rnd() * 0.35);
          g.fillRect(x + 1, r * 16 + 1, len - 2, 14);
          x += len;
        }
      }
      for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(rnd() * S, rnd() * S, 6 + rnd() * 20, 1); }
      metres = 2.5; break;
    }
    case 'concrete': {
      g.fillStyle = '#33363d'; g.fillRect(0, 0, S, S);
      speckle('#33363d', 2500, 2, 0.25);
      g.strokeStyle = '#25272c'; g.lineWidth = 2;
      g.strokeRect(1, 1, S - 2, S - 2); g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.stroke();
      metres = 6; break;
    }
    case 'sand': {
      g.fillStyle = '#5a4e39'; g.fillRect(0, 0, S, S);
      speckle('#5a4e39', 5000, 1.5, 0.35);
      metres = 3; break;
    }
    case 'arena': {                                   // event turf with mowing stripes
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#243a2c' : '#20352a'; g.fillRect(0, i * 32, S, 32); }
      speckle('#22382b', 3000, 1.5, 0.4);
      metres = 12; break;
    }
    case 'lot': {                                     // asphalt
      g.fillStyle = '#25272b'; g.fillRect(0, 0, S, S);
      speckle('#25272b', 5000, 1.5, 0.45);
      metres = 4; break;
    }
    case 'rail': {                                    // ballast and sleepers
      g.fillStyle = '#2b2a28'; g.fillRect(0, 0, S, S);
      speckle('#3a3834', 4000, 2, 0.5);
      g.fillStyle = '#3b3026';
      for (let i = 0; i < 4; i++) g.fillRect(0, i * 64 + 20, S, 18);
      metres = 2.4; break;
    }
    default: {                                        // sports courts (tinted per court)
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
      speckle('#e8e8e8', 2000, 1.5, 0.1);
      metres = 3;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, metres };
}

/** Triangulates rings (outer + holes) into the given arrays; z is constant. */
function fillRings(rings: Rings, z: number, pos: number[], uvScale = 0, uv?: number[]) {
  const pts = rings.map((r) => { const a: THREE.Vector2[] = []; for (let i = 0; i < r.length; i += 2) a.push(new THREE.Vector2(r[i], r[i + 1])); return a; });
  if (!pts.length || pts[0].length < 3) return;
  if (THREE.ShapeUtils.isClockWise(pts[0])) pts[0].reverse();
  for (let i = 1; i < pts.length; i++) if (!THREE.ShapeUtils.isClockWise(pts[i])) pts[i].reverse();
  const tris = THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1));
  const all = pts.flat();
  for (const t of tris) for (const k of t) {
    pos.push(all[k].x, all[k].y, z);
    if (uv) uv.push(all[k].x / uvScale, all[k].y / uvScale);
  }
}

export class SiteGroundLayer extends SiteLayerBase {
  constructor(data: SiteScene, shared: SiteGL) { super('site-ground-3d', data, shared, 13.5); }

  protected build() {
    const metresOf = new Map<number, number>();
    const textures = new Map<number, THREE.CanvasTexture>();
    for (const [ti] of this.data.groundTypes.entries()) {
      const t = texture(this.data.groundTypes[ti]);
      textures.set(ti, t.tex); metresOf.set(ti, t.metres);
    }
    // One mesh per ground type, drawn in file order (later surfaces sit on top).
    let order = 0;
    for (const g of this.data.ground) {
      const [t, ci, ...rings] = g as [number, number, ...number[][]];
      const pos: number[] = [], uv: number[] = [];
      fillRings(rings, 0, pos, metresOf.get(t) ?? 4, uv);
      if (!pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const mat = new THREE.MeshBasicMaterial({ map: textures.get(t), color: ci >= 0 ? this.color(ci) : 0xffffff, depthTest: false, depthWrite: false });
      if (ci >= 0) mat.color.multiplyScalar(0.9);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order++;
      this.scene.add(mesh);
    }
  }
}

// ───────────────────────────────────────────── objects

/** Merges simple parts into one geometry with a per-vertex shade (1 = full instance colour). */
function merged(parts: [THREE.BufferGeometry, number][]) {
  const geos = parts.map(([g, shade]) => {
    const x = g.index ? g.toNonIndexed() : g;
    const n = x.getAttribute('position').count;
    x.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(shade), 3));
    x.deleteAttribute('uv');
    return x;
  });
  let total = 0;
  geos.forEach((g) => (total += g.getAttribute('position').count));
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
/** A box with its base at z = 0 offsets (cx, cy, z0). */
const boxAt = (w: number, d: number, h: number, cx = 0, cy = 0, z0 = 0) => new THREE.BoxGeometry(w, d, h).translate(cx, cy, z0 + h / 2);
/** Cylinder standing on z = z0 (three's cylinders are along y; rotate to z). */
const cylAt = (rt: number, rb: number, h: number, seg = 8, z0 = 0, cx = 0, cy = 0) =>
  new THREE.CylinderGeometry(rt, rb, h, seg).rotateX(Math.PI / 2).translate(cx, cy, z0 + h / 2);
const coneAt = (r: number, h: number, seg: number, z0: number) => new THREE.ConeGeometry(r, h, seg).rotateX(Math.PI / 2).translate(0, 0, z0 + h / 2);

export class SiteObjectsLayer extends SiteLayerBase {
  private wheel?: { spin: THREE.Group; gondolas: THREE.Mesh[]; R: number };
  private beams?: { mesh: THREE.InstancedMesh; rows: number[][] };
  private readonly dummy = new THREE.Object3D();

  constructor(data: SiteScene, shared: SiteGL, private readonly animated: boolean) { super('site-objects-3d', data, shared, 14.5); }

  /** Advances the ferris wheel and the stage beams; returns true when something moved. */
  tick(now: number): boolean {
    if (!this.animated || !this.map || this.map.getZoom() < 16) return false;
    const t = now / 1000;
    if (this.wheel) {
      const a = t * 0.12;
      this.wheel.spin.rotation.y = a;
      this.wheel.gondolas.forEach((g, i) => {
        const b = a + (2 * Math.PI * i) / this.wheel!.gondolas.length;
        g.position.set(Math.cos(b) * this.wheel!.R, 0, -Math.sin(b) * this.wheel!.R - 1.2);
      });
    }
    if (this.beams) this.placeBeams(t);
    return true;
  }

  protected build() {
    const sky = new THREE.HemisphereLight(0xaab6ff, 0x2a2118, 2.6);
    sky.position.set(0, 0, 1);
    const moon = new THREE.DirectionalLight(0xffeedd, 2.2);
    moon.position.set(-0.45, -0.7, 1);
    this.scene.add(sky, moon, moon.target);

    this.buildPrisms();
    const I = this.data.inst;
    const lit = (o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });
    const glow = (color: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color });

    // Trees: low-poly crowns (round broadleaves, stacked cones for conifers).
    const trees = I['tree'] ?? [];
    const broad = trees.filter((t) => t[3] === 0), conif = trees.filter((t) => t[3] === 1);
    const trunk = merged([[cylAt(0.16, 0.24, 2.6, 6), 1]]);
    this.instanced(trunk, lit({ color: 0x5a4632 }), trees, (t, d) => this.place(d, t[0], t[1], 0, t[2], t[5]));
    const crown = merged([
      [new THREE.IcosahedronGeometry(2.0, 1).translate(0, 0, 3.9), 1],
      [new THREE.IcosahedronGeometry(1.5, 1).translate(0.9, 0.4, 5.0), 1.12],
      [new THREE.IcosahedronGeometry(1.3, 1).translate(-0.8, -0.5, 4.7), 0.9],
    ]);
    this.instanced(crown, lit({ flatShading: true }), broad, (t, d) => this.place(d, t[0], t[1], 0, t[2], t[5]), (t) => this.color(t[4]));
    const cone = merged([[coneAt(1.9, 3.6, 7, 1.6), 0.95], [coneAt(1.45, 3.0, 7, 3.6), 1.05], [coneAt(0.9, 2.4, 7, 5.4), 1.15]]);
    this.instanced(cone, lit({ flatShading: true }), conif, (t, d) => this.place(d, t[0], t[1], 0, t[2], t[5]), (t) => this.color(t[4]));

    // Shrubs and flower beds.
    this.instanced(merged([[new THREE.IcosahedronGeometry(0.8, 0).scale(1, 1, 0.75).translate(0, 0, 0.5), 1]]), lit({ flatShading: true }),
      I['bush'] ?? [], (b, d) => this.place(d, b[0], b[1], 0, b[2], (b[0] * 37) % 360), (b) => this.color(b[3]));

    // Planets on pedestals (the biggest gets a ring), and the two geodesic domes.
    const planets = I['planet'] ?? [];
    this.instanced(merged([[new THREE.SphereGeometry(1, 28, 18), 1]]), lit(), planets,
      (p, d) => { d.position.set(p[0], p[1], p[2] + p[3]); d.rotation.set(0.3, 0, 0); d.scale.setScalar(p[3]); }, (p) => this.color(p[4]));
    this.instanced(merged([[cylAt(0.5, 0.8, 0.6, 10), 1]]), lit({ color: 0x30343e }), planets, (p, d) => this.place(d, p[0], p[1], 0, 1, 0));
    for (const p of planets.filter((x) => x[5] === 1)) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(p[3] * 1.35, p[3] * 1.9, 48), new THREE.MeshLambertMaterial({ color: 0xe8d6a8, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
      ring.position.set(p[0], p[1], p[2] + p[3]); ring.rotation.set(0.45, 0.2, 0);
      this.add(ring);
    }
    for (const dm of I['dome'] ?? []) {
      // Geodesic dome: the upper half of a subdivided icosahedron, faceted, with its struts drawn on top.
      const ico = new THREE.IcosahedronGeometry(dm[2], 2);   // already non-indexed
      const ip = ico.getAttribute('position');
      const keep: number[] = [];
      for (let t = 0; t < ip.count; t += 3) {
        if (ip.getZ(t) < -0.01 || ip.getZ(t + 1) < -0.01 || ip.getZ(t + 2) < -0.01) continue;
        for (let k = 0; k < 3; k++) keep.push(ip.getX(t + k), ip.getY(t + k), ip.getZ(t + k));
      }
      const half = new THREE.BufferGeometry();
      half.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
      half.computeVertexNormals();
      const shell = new THREE.Mesh(half, new THREE.MeshLambertMaterial({ color: 0xf1e9d6, emissive: this.color(dm[3]), emissiveIntensity: 0.12, flatShading: true }));
      const struts = new THREE.LineSegments(new THREE.EdgesGeometry(half.clone().scale(1.006, 1.006, 1.006), 1), new THREE.LineBasicMaterial({ color: 0xc9a253 }));
      shell.position.set(dm[0], dm[1], 0);
      struts.position.set(dm[0], dm[1], 0);
      this.add(shell, struts);
    }

    // Camping: dome tents in many colours, and the big white star tents.
    const tent = merged([[new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(0.5, 0.42, 1.25), 1],
      [boxAt(0.35, 0.05, 0.7, 0, -0.42, 0), 0.25]]);
    this.instanced(tent, lit({ flatShading: true }), I['tent'] ?? [], (t, d) => {
      d.position.set(t[0], t[1], 0); d.rotation.set(0, 0, t[3] + Math.PI / 2); d.scale.set(t[2], t[2], 1);
    }, (t) => this.color(t[4]));
    const big = merged([[coneAt(1, 1, 10, 0), 1], [cylAt(0.08, 0.08, 1.25, 4, 0), 0.5]]);
    this.instanced(big, lit({ color: 0xf4efe6, flatShading: true }), I['bigtent'] ?? [], (b, d) => {
      d.position.set(b[0], b[1], 0); d.scale.set(b[2], b[2], b[3]); d.rotation.set(0, 0, 0);
    });

    // Parking: cars (body + darker cabin) and coaches with a window band.
    const car = merged([[boxAt(1.8, 4.3, 0.7, 0, 0, 0.3), 1], [boxAt(1.6, 2.2, 0.55, 0, -0.2, 1.0), 0.32], [boxAt(1.62, 0.6, 0.12, 0, 1.4, 1.0), 0.9]]);
    this.instanced(car, lit(), I['car'] ?? [], (c, d) => this.place(d, c[0], c[1], 0, 1, (c[2] * 180) / Math.PI), (c) => this.color(c[3]));
    const bus = merged([[boxAt(2.55, 12, 1.4, 0, 0, 0.35), 1], [boxAt(2.5, 11.6, 1.0, 0, 0, 1.75), 0.28], [boxAt(2.55, 12, 0.35, 0, 0, 2.75), 1]]);
    this.instanced(bus, lit(), I['bus'] ?? [], (c, d) => this.place(d, c[0], c[1], 0, 1, (c[2] * 180) / Math.PI), (c) => this.color(c[3]));

    // Street lamps with warm heads.
    const lamps = I['lamp'] ?? [];
    this.instanced(merged([[cylAt(0.07, 0.1, 5, 6), 1], [boxAt(0.5, 0.18, 0.1, 0.25, 0, 5), 1]]), lit({ color: 0x3d414b }), lamps, (l, d) => this.place(d, l[0], l[1], 0, 1, (l[0] * 13) % 360));
    this.instanced(new THREE.SphereGeometry(0.22, 8, 6).translate(0, 0, 4.85), glow(0xffd58a), lamps, (l, d) => this.place(d, l[0], l[1], 0, 1, 0));

    // String lights: bulbs hung on a sagging wire between two lamps.
    const bulbs: number[][] = [];
    for (const [x0, y0, x1, y1] of I['lights'] ?? []) {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(4, Math.round(len / 1.3)), sag = Math.min(1.4, len * 0.05);
      for (let i = 1; i < n; i++) {
        const f = i / n;
        bulbs.push([x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 4.7 - 4 * sag * f * (1 - f), i % 4]);
      }
    }
    const BULB = [0xffe2a8, 0xffb23d, 0xff7ad9, 0x9fd3ff].map((c) => new THREE.Color(c));
    this.instanced(new THREE.SphereGeometry(0.11, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), bulbs,
      (b, d) => { d.position.set(b[0], b[1], b[2]); d.rotation.set(0, 0, 0); d.scale.setScalar(1); }, (b) => BULB[b[3]]);

    // Food court and beer garden furniture.
    const tables = I['table'] ?? [];
    const picnic = merged([[boxAt(1.8, 0.8, 0.07, 0, 0, 0.72), 1], [boxAt(1.8, 0.28, 0.06, 0, 0.62, 0.42), 0.9], [boxAt(1.8, 0.28, 0.06, 0, -0.62, 0.42), 0.9],
      [boxAt(0.08, 1.5, 0.42, 0.7, 0, 0), 0.6], [boxAt(0.08, 1.5, 0.42, -0.7, 0, 0), 0.6], [boxAt(0.08, 0.08, 0.3, 0.7, 0, 0.42), 0.6], [boxAt(0.08, 0.08, 0.3, -0.7, 0, 0.42), 0.6]]);
    this.instanced(picnic, lit({ color: 0x8a6a48 }), tables.filter((t) => t[3] === 0), (t, d) => this.place(d, t[0], t[1], 0, 1, (t[2] * 180) / Math.PI));
    const beer = merged([[boxAt(2.4, 0.6, 0.06, 0, 0, 0.74), 1], [boxAt(2.4, 0.26, 0.05, 0, 0.62, 0.43), 0.9], [boxAt(2.4, 0.26, 0.05, 0, -0.62, 0.43), 0.9],
      [boxAt(0.06, 1.4, 0.43, 1.0, 0, 0), 0.5], [boxAt(0.06, 1.4, 0.43, -1.0, 0, 0), 0.5]]);
    this.instanced(beer, lit({ color: 0x9a7a52 }), tables.filter((t) => t[3] === 1), (t, d) => this.place(d, t[0], t[1], 0, 1, (t[2] * 180) / Math.PI));
    const umbrella = merged([[cylAt(0.035, 0.035, 2.3, 5), 0.4], [coneAt(1.5, 0.55, 8, 2.05), 1]]);
    this.instanced(umbrella, lit({ flatShading: true }), I['umbrella'] ?? [], (u, d) => this.place(d, u[0], u[1], 0, 1, (u[0] * 7) % 360), (u) => this.color(u[2]));
    const bench = merged([[boxAt(1.6, 0.45, 0.06, 0, 0, 0.42), 1], [boxAt(1.6, 0.06, 0.4, 0, -0.22, 0.5), 1], [boxAt(0.06, 0.45, 0.42, 0.7, 0, 0), 0.4], [boxAt(0.06, 0.45, 0.42, -0.7, 0, 0), 0.4]]);
    this.instanced(bench, lit({ color: 0x8b6b4a }), I['bench'] ?? [], (b, d) => this.place(d, b[0], b[1], 0, 1, (b[2] * 180) / Math.PI));
    this.instanced(merged([[cylAt(0.28, 0.25, 0.95, 10), 1], [cylAt(0.3, 0.3, 0.06, 10, 0.95), 0.7]]), lit({ color: 0x2e5a3c }), I['bin'] ?? [],
      (b, d) => this.place(d, b[0], b[1], 0, 1, 0));

    for (const w of I['wheel'] ?? []) this.buildWheel(w);
    const beams = I['beam'] ?? [];
    if (beams.length) {
      const geo = new THREE.ConeGeometry(3.2, 46, 16, 1, true).translate(0, -23, 0).rotateX(Math.PI);   // tip at origin, opens along +y
      // Fade along the beam (cone uv.y runs from the open end to the tip).
      const fc = document.createElement('canvas'); fc.width = 2; fc.height = 64;
      const fg = fc.getContext('2d')!; const grad = fg.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0, '#fff'); grad.addColorStop(0.4, '#444'); grad.addColorStop(1, '#000');
      fg.fillStyle = grad; fg.fillRect(0, 0, 2, 64);
      const fade = new THREE.CanvasTexture(fc);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, alphaMap: fade, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(geo, mat, beams.length);
      beams.forEach((b, i) => mesh.setColorAt(i, this.color(b[5])));
      mesh.frustumCulled = false;
      mesh.renderOrder = 10;
      this.beams = { mesh, rows: beams };
      this.placeBeams(0);
      this.add(mesh);
    }
  }

  /** Every stall, stage, fence and court structure merged into three meshes (lit, glowing, glass). */
  private buildPrisms() {
    const buckets = [0, 1, 2].map(() => ({ pos: [] as number[], nor: [] as number[], col: [] as number[] }));
    for (const p of this.data.prisms) {
      const [ci, base, top, e, ...rings] = p as [number, number, number, number, ...number[][]];
      const B = buckets[e] ?? buckets[0];
      const c = this.color(ci);
      const before = B.pos.length;
      fillRings(rings, top, B.pos);
      for (let i = before; i < B.pos.length; i += 3) { B.nor.push(0, 0, 1); B.col.push(c.r, c.g, c.b); }
      for (let ri = 0; ri < rings.length; ri++) {
        const r = rings[ri];
        const n = r.length / 2;
        // Signed area tells the winding; outer rings face out, holes face into the hole.
        let area = 0;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1]; }
        const sgn = (area > 0 ? 1 : -1) * (ri === 0 ? 1 : -1);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const ax = r[2 * i], ay = r[2 * i + 1], bx = r[2 * j], by = r[2 * j + 1];
          const len = Math.hypot(bx - ax, by - ay) || 1;
          const nx = ((by - ay) / len) * sgn, ny = (-(bx - ax) / len) * sgn;
          // Two triangles; the bottom edge is darkened a little (contact shade).
          const quad = [[ax, ay, base, 0.62], [bx, by, base, 0.62], [bx, by, top, 1], [ax, ay, base, 0.62], [bx, by, top, 1], [ax, ay, top, 1]];
          for (const [x, y, z, k] of quad) {
            B.pos.push(x, y, z); B.nor.push(nx, ny, 0);
            const kk = e === 1 ? 1 : k * 0.92;
            B.col.push(c.r * kk, c.g * kk, c.b * kk);
          }
        }
      }
    }
    const mats = [
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      new THREE.MeshBasicMaterial({ vertexColors: true }),
      new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.32, depthWrite: false }),
    ];
    buckets.forEach((b, i) => {
      if (!b.pos.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      const m = new THREE.Mesh(geo, mats[i]);
      if (i === 2) m.renderOrder = 5;
      this.add(m);
    });
  }

  private buildWheel([x, y, R, hub, ux, uy]: number[]) {
    const frame = new THREE.Group();                         // local: x along the wheel, y = axle, z up
    frame.position.set(x, y, 0);
    frame.rotation.z = Math.atan2(uy, ux);
    const steel = new THREE.MeshLambertMaterial({ color: 0xd9d4ee });
    const legs = new THREE.MeshLambertMaterial({ color: 0x8a85a8 });
    for (const side of [-1.5, 1.5]) for (const sx of [-1, 1]) {
      const len = Math.hypot(R * 0.55, hub);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, len, 6).rotateX(Math.PI / 2), legs);
      leg.position.set((sx * R * 0.55) / 2, side, hub / 2);
      leg.rotation.y = Math.atan2(-sx * R * 0.55, hub);
      frame.add(leg);
    }
    const spin = new THREE.Group();
    spin.position.set(0, 0, hub);
    for (const side of [-0.8, 0.8]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.18, 6, 64).rotateX(Math.PI / 2), steel);
      rim.position.y = side;
      spin.add(rim);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, R, 4).rotateX(Math.PI / 2), steel);
        sp.position.set((Math.cos(a) * R) / 2, side, (Math.sin(a) * R) / 2);
        sp.rotation.y = Math.PI / 2 - a;
        spin.add(sp);
      }
    }
    // Rim lights.
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), 96);
    const tmp = new THREE.Object3D();
    const cols = [0xff5ad1, 0xd6f33c, 0x3d9bff, 0xffb23d].map((c) => new THREE.Color(c));
    for (let k = 0; k < 96; k++) {
      const a = (k / 48) * Math.PI * 2;
      tmp.position.set(Math.cos(a) * R, k < 48 ? -0.8 : 0.8, Math.sin(a) * R);
      tmp.updateMatrix();
      bulbs.setMatrixAt(k, tmp.matrix);
      bulbs.setColorAt(k, cols[k % 4]);
    }
    bulbs.frustumCulled = false;
    spin.add(bulbs);
    spin.add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.4, 12), new THREE.MeshLambertMaterial({ color: 0xffffff })));
    frame.add(spin);
    const gondolas: THREE.Mesh[] = [];
    const gc = [0xff5ad1, 0xd6f33c, 0x3d9bff, 0xffb23d];
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.4, 1.5), new THREE.MeshLambertMaterial({ color: gc[i % 4] }));
      const holder = new THREE.Group();
      holder.position.set(0, 0, hub);
      holder.add(g);
      frame.add(holder);
      gondolas.push(g);
    }
    this.wheel = { spin, gondolas, R };
    this.add(frame);
    this.tick(0);
    if (!this.animated) {                                  // static pose
      gondolas.forEach((g, i) => { const b = (2 * Math.PI * i) / gondolas.length; g.position.set(Math.cos(b) * R, 0, -Math.sin(b) * R - 1.2); });
    }
  }

  private placeBeams(t: number) {
    const { mesh, rows } = this.beams!;
    rows.forEach((b, i) => {
      const [x, y, z, fx, fy, , phase] = b;
      const yaw = Math.atan2(fy, fx) - Math.PI / 2 + Math.sin(t * 0.7 + phase * 1.3) * 0.55;
      const tilt = 0.55 + Math.sin(t * 0.5 + phase) * 0.25;   // lean forward over the crowd
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.rotateZ(yaw);
      this.dummy.rotateX(Math.PI / 2 - tilt);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private place(d: THREE.Object3D, x: number, y: number, z: number, s: number, yawDeg: number) {
    d.position.set(x, y, z);
    d.rotation.set(0, 0, (yawDeg * Math.PI) / 180);
    d.scale.setScalar(s);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, rows: number[][], set: (r: number[], d: THREE.Object3D) => void,
                    color?: (r: number[]) => THREE.Color) {
    if (!rows.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, rows.length);
    rows.forEach((r, i) => {
      set(r, this.dummy);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      if (color) mesh.setColorAt(i, color(r));
    });
    this.add(mesh);
  }

  private add(...objs: THREE.Object3D[]) {
    for (const o of objs) { o.traverse((x) => (x.frustumCulled = false)); this.scene.add(o); }
  }
}

/** Creates the two layers that share one three.js renderer. */
export function createSiteLayers(data: SiteScene, animated: boolean) {
  const shared = new SiteGL();
  return { ground: new SiteGroundLayer(data, shared), objects: new SiteObjectsLayer(data, shared, animated) };
}
