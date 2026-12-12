import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LngLat, MapBundle, VenueView, ZoneView } from '../api/models';
import { Projector, area, bbox, closeRing, densityHex, hashString, inside, rng, scatter } from './geo';

/** Minimal GeoJSON shapes of the offline basemap (OpenStreetMap-derived). */
type Ring = LngLat[];
interface BaseFeature {
  properties: { kind?: string; tier?: string; h?: number };
  geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] } | { type: 'LineString'; coordinates: LngLat[] };
}
export interface Basemap { features: BaseFeature[] }

export interface SceneOptions { interactive: boolean; compact: boolean; pitch: number; reducedMotion: boolean }
export interface SceneCallbacks {
  /** Click (not drag) on the map: ground position and the zone under it, if any. */
  click(lat: number, lng: number, zoneId: string | null): void;
  /** The camera moved or the view resized: HTML overlays need re-positioning. */
  viewChanged(): void;
}

type EN = [number, number];
interface ZoneState {
  zone: ZoneView; ring: EN[]; area: number; fill: THREE.Mesh; curtain: THREE.Mesh; edge: THREE.LineLoop;
  curtainMat: THREE.ShaderMaterial; pool: Float32Array; poolSize: number; stage: boolean;
}
interface Fly { from: CamState; to: CamState; t0: number; dur: number }
interface CamState { tx: number; tz: number; radius: number; theta: number; phi: number }

const FOV = 42;
const MAX_PEOPLE = 3600;
const SKY_TOP = '#6f9fe0', SKY_MID = '#b9d2f0', HORIZON = '#f2d2ae';
const PEOPLE_COLORS = ['#ff5d73', '#ffd166', '#06d6a0', '#3aa0ff', '#ef476f', '#f78c6b', '#83d483', '#f4f4f0', '#26272b', '#8e7dff', '#ff9f1c', '#2ec4b6', '#e9c46a', '#c77dff'];
const WALLS = ['#f4efe6', '#efe5d3', '#e8dcc5', '#f7f2ea', '#e2e5e7', '#f1e3cf', '#e9e0d6'];
const ROOFS = ['#c2573a', '#b4492f', '#d0704c', '#9a4a36', '#6f7a86', '#a59d93', '#c9643f', '#7d8b74'];
const CANOPY = ['#4f8a3a', '#5f9b45', '#3f7a34', '#6aa84f', '#7fb35a', '#4c9a52'];
const TENTS = ['#ff6b6b', '#ffd93d', '#6bcB77', '#4d96ff', '#ff922b', '#b197fc', '#22b8cf', '#f06595', '#94d82d'];
const BEAMS = [0xd6f33c, 0xff4fd8, 0x4fd8ff, 0xffffff, 0xa78bfa];

/**
 * The 3D festival scene (three.js): golden-hour lighting with soft shadows, the real Costinești
 * streets and buildings, sea with moving glints, trees, tents and umbrellas, modelled stages with
 * LED walls and light beams, crowd-density zones as glowing light curtains, a live heat layer and
 * an animated crowd whose size follows the measured density. Pure three.js, no Angular here.
 */
export class FestivalScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: MapControls;
  private readonly proj: Projector;
  private readonly clock = new THREE.Clock();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly zones = new Map<string, ZoneState>();
  private readonly site: { minX: number; minY: number; maxX: number; maxY: number };
  private readonly lastCam = new THREE.Matrix4();
  private readonly resizeObs: ResizeObserver;
  private readonly visObs: IntersectionObserver;
  private people!: THREE.InstancedMesh;
  private peopleData = new Float32Array(MAX_PEOPLE * 5);
  private peopleCount = 0;
  private heat!: THREE.Mesh;
  private heatCanvas = document.createElement('canvas');
  private heatTex!: THREE.CanvasTexture;
  private water: THREE.Texture | null = null;
  private beams: { mesh: THREE.Mesh; base: number; speed: number; phase: number }[] = [];
  private screens: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; hue: number }[] = [];
  /** Objects that "build themselves" when they appear (scale.y 0 → 1). */
  private grow: { o: THREE.Object3D; t0: number }[] = [];
  private venueTops = new Map<string, number>();
  private closures: THREE.Group | null = null;
  private tapeMat: THREE.ShaderMaterial | null = null;
  private fly: Fly | null = null;
  private time = 0;
  private lastScreen = 0;
  private running = false;
  private visible = true;
  private disposed = false;
  private downAt: { x: number; y: number; t: number } | null = null;
  private hoverQueued = false;
  private selectedId: string | null = null;
  private route: THREE.Group | null = null;
  private routeMat: THREE.ShaderMaterial | null = null;

  constructor(private readonly host: HTMLElement, private readonly bundle: MapBundle, private readonly opts: SceneOptions,
              private readonly cb: SceneCallbacks) {
    const f = bundle.festival;
    this.proj = new Projector(f.centerLat, f.centerLng);
    const allZone = bundle.zones.flatMap((z) => z.polygon.map(([lng, lat]) => this.proj.en(lng, lat)));
    this.site = allZone.length ? bbox(allZone) : { minX: -400, minY: -400, maxX: 400, maxY: 400 };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.compact ? 1.5 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', `3D map of ${f.name}`);
    host.appendChild(canvas);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 2, 12000);
    this.controls = new MapControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 45;
    this.controls.maxDistance = 2600;
    this.controls.maxPolarAngle = 1.22;
    this.controls.zoomSpeed = 1.1;
    this.controls.enabled = opts.interactive;
    this.controls.addEventListener('start', () => (this.fly = null));
    this.controls.addEventListener('change', () => this.clampTarget());

    this.buildEnvironment();
    this.buildZones();
    this.buildVenues();
    this.buildCrowdMeshes();
    this.buildHeat();
    this.resize();
    this.placeInitialCamera();

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointermove', this.onMove);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.visObs = new IntersectionObserver((e) => { this.visible = e.some((x) => x.isIntersecting); this.updateLoop(); });
    this.visObs.observe(host);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.updateLoop();
  }

  // ───────────────────────────────────────────── public API

  /** Adds the streets, buildings, beach, greenery and sea once the basemap file arrives. */
  setBasemap(map: Basemap) {
    if (this.disposed) return;
    const byKind = (k: string) => map.features.filter((f) => f.properties.kind === k);
    const polys = (k: string) => byKind(k).flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []));
    const noise = this.noiseTexture();

    const sea = polys('sea');
    if (sea.length) this.addSea(sea);
    this.addFlat(polys('green'), '#6c9b4c', -8, noise, 1 / 10);
    this.addFlat(polys('sand'), '#ecd8a6', -7, noise, 1 / 6);
    this.addFlat(polys('site'), '#d9c08d', -6, noise, 1 / 7);
    this.addFlat(polys('plaza'), '#eadcb9', -5.5, noise, 1 / 5);
    const roads = byKind('road').filter((f) => f.geometry.type === 'LineString');
    const lines = (tier: string) => roads.filter((r) => (r.properties.tier ?? 'path') === tier).map((r) => (r.geometry.coordinates as LngLat[]).map(([lng, lat]) => this.proj.en(lng, lat)));
    this.addRibbon(lines('path'), 2.6, '#e3d6b6', -5);
    // Festival walkways (the routing network): wide paved promenades, as on the site plan.
    this.addRibbon(lines('walk'), 5.5, '#efe4c6', -4.5);
    this.addRibbon(lines('minor'), 6, '#64676e', -4);
    this.addRibbon(lines('major'), 9.5, '#4a4d54', -3);
    this.addDashes(lines('major'));
    this.addBuildings(byKind('building'));
    this.addTrees(polys('green'));
  }

  /** Live crowd: zone colours, curtains, heat layer and the number of people drawn. */
  setCrowd(density: Map<string, number>, flagged: Set<string>, selected: string | null) {
    this.selectedId = selected;
    for (const s of this.zones.values()) {
      const d = density.get(s.zone.id) ?? 0;
      const col = new THREE.Color(densityHex(d));
      const sel = s.zone.id === selected;
      (s.fill.material as THREE.MeshBasicMaterial).color.copy(col);
      (s.fill.material as THREE.MeshBasicMaterial).opacity = sel ? 0.42 : 0.2;
      (s.edge.material as THREE.LineBasicMaterial).color.copy(col);
      s.curtainMat.uniforms['uColor'].value.copy(col);
      s.curtainMat.uniforms['uOpacity'].value = sel ? 0.95 : 0.62;
      s.curtainMat.uniforms['uPulse'].value = flagged.has(s.zone.id) ? 1 : 0;
      s.curtain.scale.y = sel ? 2.2 : 1;
    }
    this.layoutPeople(density);
    this.paintHeat(density);
  }

  setHeatVisible(v: boolean) { if (this.heat) this.heat.visible = v; }

  /** Screen position (CSS px inside the host) of a ground point raised by `height` metres. */
  toScreen(lng: number, lat: number, height = 0): { x: number; y: number; depth: number; visible: boolean } {
    const [x, z] = this.proj.xz(lng, lat);
    const v = new THREE.Vector3(x, height, z);
    const depth = v.distanceTo(this.camera.position);
    v.project(this.camera);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const visible = v.z < 1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.2 && v.y < 1.2;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, depth, visible };
  }

  venueTop(id: string): number { return this.venueTops.get(id) ?? 3; }

  /** Camera distance to the point it looks at, in metres (used to declutter markers). */
  distance(): number { return this.camera.position.distanceTo(this.controls.target); }

  flyTo(lat: number, lng: number, zoom = 17.6) {
    const [x, z] = this.proj.xz(lng, lat);
    const cur = this.camState();
    this.startFly({ tx: x, tz: z, radius: this.zoomToRadius(zoom), theta: cur.theta, phi: Math.max(cur.phi, 0.55) }, 1300);
  }

  flyToZone(zoneId: string) {
    const s = this.zones.get(zoneId);
    if (!s) return;
    const b = bbox(s.ring);
    const [x, z] = [(b.minX + b.maxX) / 2, -(b.minY + b.maxY) / 2];
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY);
    const cur = this.camState();
    this.startFly({ tx: x, tz: z, radius: THREE.MathUtils.clamp(size * 1.9, 120, 900), theta: cur.theta, phi: Math.max(cur.phi, 0.7) }, 1300);
  }

  recenter() { this.startFly(this.homeState(), 1100); }

  /**
   * Draws a walking route (or clears it with null): a glowing lime path with chevrons flowing
   * towards the destination, and a light beam on the destination so it is visible from afar.
   */
  setRoute(points: LngLat[] | null) {
    if (this.route) {
      this.scene.remove(this.route);
      this.route.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if (m.material && m.material !== this.routeMat) (m.material as THREE.Material).dispose(); });
      this.route = null;
    }
    if (!points || points.length < 2 || this.disposed) { this.renderOnce(); return; }
    const pts = points.map(([lng, lat]) => this.proj.en(lng, lat));
    this.routeMat ??= new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uScale: { value: 4 }, uColor: { value: new THREE.Color('#d6f33c') } },
      vertexShader: `attribute float aDist; attribute float aSide; varying float vDist; varying float vSide;
        void main() { vDist = aDist; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform float uScale; uniform vec3 uColor; varying float vDist; varying float vSide;
        void main() {
          float edge = 1.0 - smoothstep(0.78, 1.0, abs(vSide));
          // Dark chevrons pointing along the route, flowing towards the destination.
          float s = fract((vDist - abs(vSide) * uScale * 0.55 - uTime * 9.0) / (uScale * 2.4));
          float chev = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.22, 0.3, s)) * (1.0 - smoothstep(0.45, 0.62, abs(vSide)));
          vec3 col = mix(uColor, vec3(0.08, 0.09, 0.1), chev * 0.85);
          gl_FragColor = vec4(col, 0.96 * edge);
        }`,
    });
    // Width follows the length of the walk, so a long route stays readable when zoomed out.
    const b0 = bbox(pts);
    const w = THREE.MathUtils.clamp(Math.max(b0.maxX - b0.minX, b0.maxY - b0.minY) / 55, 4.5, 11);
    this.routeMat.uniforms['uScale'].value = w;
    const g = new THREE.Group();
    g.add(this.routeRibbon(pts, w * 2.1, new THREE.MeshBasicMaterial({ color: '#d6f33c', transparent: true, opacity: 0.25, depthWrite: false }), 0.24));
    g.add(this.routeRibbon(pts, w * 1.35, new THREE.MeshBasicMaterial({ color: '#15161a', transparent: true, opacity: 0.55, depthWrite: false }), 0.28));
    g.add(this.routeRibbon(pts, w, this.routeMat, 0.32));
    // Destination: a soft vertical light beam and a ring on the ground.
    const [ex, ey] = pts[pts.length - 1];
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 70, 24, 1, true), new THREE.MeshBasicMaterial({
      color: '#d6f33c', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    beam.position.set(ex, 35, -ey);
    const ringM = new THREE.Mesh(new THREE.RingGeometry(w * 0.9, w * 1.4, 40), new THREE.MeshBasicMaterial({ color: '#d6f33c', transparent: true, opacity: 0.9, depthWrite: false }));
    ringM.rotation.x = -Math.PI / 2;
    ringM.position.set(ex, 0.4, -ey);
    const [sx, sy] = pts[0];
    const startM = new THREE.Mesh(new THREE.CircleGeometry(w * 0.75, 32), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false }));
    startM.rotation.x = -Math.PI / 2;
    startM.position.set(sx, 0.42, -sy);
    g.add(beam, ringM, startM);
    g.renderOrder = 20;
    g.traverse((o) => (o.renderOrder = 20));
    this.route = g;
    this.scene.add(g);
    this.renderOnce();
  }

  /**
   * Closed zones and walkways (set by organizers): barrier-tape stripes along closed paths and a
   * red outline with a light red fill on closed zones. Navigation routes around them.
   */
  setClosures(paths: LngLat[][], rings: LngLat[][]) {
    if (this.closures) {
      this.scene.remove(this.closures);
      this.closures.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if (m.material && m.material !== this.tapeMat) (m.material as THREE.Material).dispose(); });
      this.closures = null;
    }
    if (this.disposed || (!paths.length && !rings.length)) { this.renderOnce(); return; }
    this.tapeMat ??= new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute float aDist; attribute float aSide; varying float vDist; varying float vSide;
        void main() { vDist = aDist; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying float vDist; varying float vSide;
        void main() {
          float s = step(0.5, fract((vDist + vSide * 2.5) / 5.0));
          vec3 col = mix(vec3(1.0, 0.23, 0.31), vec3(0.98, 0.97, 0.95), s);
          gl_FragColor = vec4(col, 0.95);
        }`,
    });
    const g = new THREE.Group();
    const shadow = new THREE.MeshBasicMaterial({ color: '#2a0a0e', transparent: true, opacity: 0.45, depthWrite: false });
    for (const path of paths) {
      if (path.length < 2) continue;
      const pts = path.map(([lng, lat]) => this.proj.en(lng, lat));
      g.add(this.routeRibbon(pts, 9, shadow, 0.34));
      g.add(this.routeRibbon(pts, 6, this.tapeMat, 0.36));
    }
    const fill = new THREE.MeshBasicMaterial({ color: '#ff3b4f', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    for (const ring of rings) {
      if (ring.length < 3) continue;
      const pts = ring.map(([lng, lat]) => this.proj.en(lng, lat));
      g.add(this.routeRibbon([...pts, pts[0], pts[1]], 3.5, this.tapeMat, 0.38));
      const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      const area = new THREE.Mesh(new THREE.ShapeGeometry(shape), fill);
      area.rotation.x = -Math.PI / 2;
      area.position.y = 0.3;
      g.add(area);
    }
    g.traverse((o) => (o.renderOrder = 19));
    this.closures = g;
    this.scene.add(g);
    this.renderOnce();
  }

  /**
   * Follow mode for live navigation: the camera trails the walker, pitched and turned the way
   * they are walking (when the heading is known), with the walker in the lower part of the screen.
   */
  follow(lat: number, lng: number, headingDeg: number | null, radius = 150, ms = 850) {
    const [x, z] = this.proj.xz(lng, lat);
    const cur = this.camState();
    let theta = cur.theta;
    if (headingDeg != null) {
      // Turn the short way round (355° → 5° is a 10° turn, not 350°).
      const want = -THREE.MathUtils.degToRad(headingDeg);
      theta = cur.theta + THREE.MathUtils.euclideanModulo(want - cur.theta + Math.PI, Math.PI * 2) - Math.PI;
    }
    const ahead = radius * 0.28;
    this.startFly({ tx: x - Math.sin(theta) * ahead, tz: z - Math.cos(theta) * ahead, radius, theta, phi: 0.92 }, ms);
  }

  /** Frames a route (top-down-ish, rotated like the site plan) so the whole walk is visible. */
  flyToRoute(points: LngLat[]) {
    if (points.length < 2) return;
    const b = bbox(points.map(([lng, lat]) => this.proj.en(lng, lat)));
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY, 80);
    const cur = this.camState();
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    // Fit the narrow side of the screen (phones are tall), with some margin.
    const radius = THREE.MathUtils.clamp((size / 2 / (t * Math.min(1, this.camera.aspect))) * 1.15, 160, 2200);
    const phi = 0.42;
    // Keep the route in the upper part of the screen: the directions sheet covers the bottom.
    const shift = radius * t * 0.5;
    const tx = (b.minX + b.maxX) / 2 + Math.sin(cur.theta) * shift;
    const tz = -(b.minY + b.maxY) / 2 + Math.cos(cur.theta) * shift;
    this.startFly({ tx, tz, radius, theta: cur.theta, phi }, 1200);
  }

  zoomBy(factor: number) {
    const cur = this.camState();
    this.startFly({ ...cur, radius: THREE.MathUtils.clamp(cur.radius * factor, this.controls.minDistance, this.controls.maxDistance) }, 380);
  }

  /** Top-down ↔ tilted 3D. */
  toggleTilt() {
    const cur = this.camState();
    this.startFly({ ...cur, phi: cur.phi > 0.35 ? 0.001 : 0.95 }, 700);
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObs.disconnect();
    this.visObs.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    const c = this.renderer.domElement;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointermove', this.onMove);
    this.controls.dispose();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) textures.add(v);
        mat.dispose();
      }
    });
    if (this.scene.background instanceof THREE.Texture) textures.add(this.scene.background);
    textures.forEach((t) => t.dispose());
    this.renderer.dispose();
    c.remove();
  }

  // ───────────────────────────────────────────── camera

  private camState(): CamState {
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    return { tx: this.controls.target.x, tz: this.controls.target.z, radius: s.radius, theta: s.theta, phi: s.phi };
  }

  private applyCam(c: CamState) {
    this.controls.target.set(c.tx, 0, c.tz);
    const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(c.radius, Math.max(0.001, c.phi), c.theta));
    this.camera.position.copy(this.controls.target).add(off);
    this.camera.lookAt(this.controls.target);
  }

  /** Same framing as the festival's default zoom on a classic 2D map (scale at the centre). */
  private homeState(): CamState {
    const f = this.bundle.festival;
    const w = this.host.clientWidth || 1000;
    const zoom = f.defaultZoom + Math.log2(Math.min(1, Math.max(w, 320) / 1000)) * 0.5 + (this.opts.compact ? -0.3 : 0);
    return {
      tx: 0, tz: 0, radius: this.zoomToRadius(zoom),
      theta: -THREE.MathUtils.degToRad(f.bearing), phi: THREE.MathUtils.degToRad(THREE.MathUtils.clamp(this.opts.pitch, 0, 68)),
    };
  }

  private placeInitialCamera() {
    const home = this.homeState();
    if (this.opts.reducedMotion) { this.applyCam(home); return; }
    // Cinematic entrance: swoop down from high above while the town "builds" itself.
    this.applyCam({ ...home, radius: home.radius * 1.75, theta: home.theta + 0.7, phi: 0.2 });
    this.startFly(home, 2300);
  }

  private startFly(to: CamState, dur: number) {
    const from = this.camState();
    let dt = to.theta - from.theta;
    while (dt > Math.PI) dt -= Math.PI * 2;
    while (dt < -Math.PI) dt += Math.PI * 2;
    this.fly = { from, to: { ...to, theta: from.theta + dt }, t0: this.time, dur: this.opts.reducedMotion ? 1 : dur / 1000 };
    this.updateLoop();
  }

  private stepFly() {
    const f = this.fly!;
    const p = Math.min(1, (this.time - f.t0) / f.dur);
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const l = (a: number, b: number) => a + (b - a) * e;
    this.applyCam({
      tx: l(f.from.tx, f.to.tx), tz: l(f.from.tz, f.to.tz), radius: f.from.radius * Math.pow(f.to.radius / f.from.radius, e),
      theta: l(f.from.theta, f.to.theta), phi: l(f.from.phi, f.to.phi),
    });
    if (p >= 1) this.fly = null;
  }

  private zoomToRadius(zoom: number) {
    const mpp = (78271.5 * Math.cos((this.proj.lat0 * Math.PI) / 180)) / 2 ** zoom; // 512 px tiles
    const h = this.host.clientHeight || 600;
    return THREE.MathUtils.clamp((mpp * h) / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)), this.controls.minDistance, this.controls.maxDistance);
  }

  private clampTarget() {
    const s = this.site, m = 700, t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, s.minX - m, s.maxX + m);
    t.z = THREE.MathUtils.clamp(t.z, -s.maxY - m, -s.minY + m);
    t.y = 0;
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.cb.viewChanged();
    if (!this.running) this.renderer.render(this.scene, this.camera);
  }

  // ───────────────────────────────────────────── loop

  private readonly onVisibility = () => this.updateLoop();

  private updateLoop() {
    const run = !this.disposed && this.visible && !document.hidden;
    if (run === this.running) return;
    this.running = run;
    if (run) { this.clock.getDelta(); this.renderer.setAnimationLoop(this.frame); }
    else this.renderer.setAnimationLoop(null);
  }

  private readonly frame = () => {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    const motion = !this.opts.reducedMotion;
    if (this.fly) this.stepFly();
    else if (!this.opts.interactive && motion) {
      const c = this.camState();
      this.applyCam({ ...c, theta: c.theta + dt * 0.035 });
    }
    if (this.opts.interactive) this.controls.update(dt);

    if (this.grow.length) {
      this.grow = this.grow.filter(({ o, t0 }) => {
        const p = motion ? Math.min(1, Math.max(0, (this.time - t0) / 1.5)) : 1;
        o.scale.y = Math.max(0.001, 1 - Math.pow(1 - p, 3));
        return p < 1;
      });
    }
    if (motion) {
      this.animatePeople();
      for (const b of this.beams) b.mesh.rotation.z = b.base + Math.sin(this.time * b.speed + b.phase) * 0.32;
      if (this.water) this.water.offset.set(this.time * 0.006, this.time * 0.0035);
      if (this.time - this.lastScreen > 0.09) { this.lastScreen = this.time; this.paintScreens(); }
    }
    for (const s of this.zones.values()) s.curtainMat.uniforms['uTime'].value = this.time;
    if (this.routeMat) this.routeMat.uniforms['uTime'].value = motion ? this.time : 0;

    const dist = this.camera.position.distanceTo(this.controls.target);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist * 1.4;
    fog.far = dist * 5 + 1500;

    this.renderer.render(this.scene, this.camera);
    this.camera.updateMatrixWorld();
    if (!this.lastCam.equals(this.camera.matrixWorld)) {
      this.lastCam.copy(this.camera.matrixWorld);
      this.cb.viewChanged();
    }
  };

  // ───────────────────────────────────────────── input

  private readonly onDown = (e: PointerEvent) => { this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; };

  private readonly onUp = (e: PointerEvent) => {
    const d = this.downAt;
    this.downAt = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7 || performance.now() - d.t > 600) return;
    this.pointer(e);
    const hit = this.raycaster.ray.intersectPlane(this.ground, new THREE.Vector3());
    if (!hit) return;
    const { lat, lng } = this.proj.lngLat(hit.x, hit.z);
    this.cb.click(lat, lng, this.zoneUnderPointer());
  };

  private readonly onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || this.hoverQueued || this.downAt) return;
    this.hoverQueued = true;
    requestAnimationFrame(() => {
      this.hoverQueued = false;
      if (this.disposed) return;
      this.pointer(e);
      this.renderer.domElement.style.cursor = this.zoneUnderPointer() ? 'pointer' : '';
    });
  };

  private pointer(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
  }

  private zoneUnderPointer(): string | null {
    const hits = this.raycaster.intersectObjects([...this.zones.values()].map((s) => s.fill), false);
    return (hits[0]?.object.userData['zoneId'] as string | undefined) ?? null;
  }

  // ───────────────────────────────────────────── environment

  private buildEnvironment() {
    this.scene.background = this.gradientTexture([SKY_TOP, SKY_MID, HORIZON]);
    this.scene.fog = new THREE.Fog(HORIZON, 1500, 6000);

    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x8a7350, 1.3));
    const sun = new THREE.DirectionalLight(0xffd8ae, 2.9);
    const cx = (this.site.minX + this.site.maxX) / 2, cz = -(this.site.minY + this.site.maxY) / 2;
    const ext = Math.max(this.site.maxX - this.site.minX, this.site.maxY - this.site.minY) / 2 + 380;
    sun.position.set(cx - 620, 560, cz + 300);
    sun.target.position.set(cx, 0, cz);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.opts.compact ? 1024 : 2048, this.opts.compact ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 80, far: 2400 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.scene.add(sun, sun.target);

    // Land under everything; it fades into the haze long before its edges.
    const patches = this.patchTexture();
    patches.repeat.set(16000 / 520, 16000 / 520);
    const land = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#ffffff', map: patches, depthWrite: false }));
    land.receiveShadow = true;
    land.renderOrder = -10;
    this.scene.add(land);
  }

  private addSea(rings: Ring[][]) {
    const shapes = rings.map((r) => this.shape(r));
    // The basemap stops at its bounding box: continue the sea beyond it so it never ends in a hard edge.
    const sea = rings[0][0].map(([lng, lat]) => this.proj.en(lng, lat));
    const b = bbox(sea);
    const far = 9000;
    const coastAt = (pred: (p: EN) => boolean) => Math.min(...sea.filter(pred).map((p) => p[0]));
    const top = coastAt((p) => p[1] > b.maxY - 40), bottom = coastAt((p) => p[1] < b.minY + 40);
    const rect = (x0: number, y0: number, x1: number, y1: number) => new THREE.Shape([new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)]);
    shapes.push(rect(b.maxX - 1, b.minY, far, b.maxY));
    if (Number.isFinite(top)) shapes.push(rect(top, b.maxY - 1, far, far));
    if (Number.isFinite(bottom)) shapes.push(rect(bottom, -far, far, b.minY + 1));

    const tex = this.waterNormals();
    tex.repeat.set(1 / 38, 1 / 38);
    this.water = tex;
    const mat = new THREE.MeshPhongMaterial({
      color: '#1d8fb8', specular: '#fff1d6', shininess: 120, normalMap: tex, normalScale: new THREE.Vector2(0.55, 0.55), depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shapes).rotateX(-Math.PI / 2), mat);
    mesh.renderOrder = -9;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private addFlat(rings: Ring[][], color: string, order: number, noise: THREE.Texture, repeat: number) {
    if (!rings.length) return;
    const tex = noise.clone();
    tex.repeat.set(repeat, repeat);
    tex.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(rings.map((r) => this.shape(r))).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color, map: tex, depthWrite: false }));
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private addRibbon(lines: EN[][], width: number, color: string, order: number) {
    const pos: number[] = [];
    const tri = (a: EN, b: EN, c: EN) => {
      // World coords (e, 0, -n); keep triangles facing up.
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const [p, q] = cross >= 0 ? [b, c] : [c, b];
      pos.push(a[0], 0, -a[1], p[0], 0, -p[1], q[0], 0, -q[1]);
    };
    const hw = width / 2;
    for (const line of lines) {
      for (let i = 0; i < line.length - 1; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        const nx = (-dy / len) * hw, ny = (dx / len) * hw;
        const a1: EN = [a[0] + nx, a[1] + ny], a2: EN = [a[0] - nx, a[1] - ny], b1: EN = [b[0] + nx, b[1] + ny], b2: EN = [b[0] - nx, b[1] - ny];
        tri(a1, a2, b2);
        tri(a1, b2, b1);
      }
      // Round joints so bends don't show wedges.
      for (let i = 1; i < line.length - 1; i++) {
        const c = line[i];
        for (let k = 0; k < 8; k++) {
          const t0 = (k / 8) * Math.PI * 2, t1 = ((k + 1) / 8) * Math.PI * 2;
          tri(c, [c[0] + Math.cos(t0) * hw, c[1] + Math.sin(t0) * hw], [c[0] + Math.cos(t1) * hw, c[1] + Math.sin(t1) * hw]);
        }
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, depthWrite: false }));
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  /** A flat strip along a polyline with distance-along and side attributes (for the route shader). */
  private routeRibbon(line: EN[], width: number, mat: THREE.Material, y: number): THREE.Mesh {
    const pos: number[] = [], dist: number[] = [], side: number[] = [], idx: number[] = [];
    const hw = width / 2;
    let acc = 0;
    for (let i = 0; i < line.length; i++) {
      const p = line[i];
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      // Mitre at joints (capped so sharp turns don't spike).
      let nx = -dy, ny = dx, k = 1;
      if (i > 0 && i < line.length - 1) {
        const ux = p[0] - a[0], uy = p[1] - a[1], ul = Math.hypot(ux, uy) || 1;
        const n1x = -uy / ul, n1y = ux / ul;
        k = Math.min(2.2, 1 / Math.max(0.35, nx * n1x + ny * n1y));
      }
      if (i > 0) acc += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]);
      nx *= hw * k; ny *= hw * k;
      pos.push(p[0] + nx, y, -(p[1] + ny), p[0] - nx, y, -(p[1] - ny));
      dist.push(acc, acc);
      side.push(1, -1);
      if (i > 0) { const q = i * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    return m;
  }

  private renderOnce() { if (!this.running && !this.disposed) this.renderer.render(this.scene, this.camera); }

  /** Dashed centre lines on major roads. */
  private addDashes(lines: EN[][]) {
    const dashes: EN[][] = [];
    for (const line of lines) {
      let carry = 0;
      for (let i = 0; i < line.length - 1; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = carry; s < len; s += 9) {
          const e = Math.min(len, s + 3.5);
          const p = (t: number): EN => [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len];
          dashes.push([p(s), p(e)]);
          carry = s + 9 - len;
        }
      }
    }
    this.addRibbon(dashes, 0.35, '#f1ede2', -2);
  }

  private addBuildings(features: BaseFeature[]) {
    const rand = rng(1234);
    const geos: THREE.BufferGeometry[] = [];
    const roof = new THREE.Color(), wall = new THREE.Color();
    for (const f of features) {
      const rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      const h = (f.properties.h ?? 7) * (0.9 + rand() * 0.5);
      roof.set(ROOFS[Math.floor(rand() * ROOFS.length)]);
      wall.set(WALLS[Math.floor(rand() * WALLS.length)]);
      for (const r of rings) {
        const g = new THREE.ExtrudeGeometry(this.shape(r as Ring[]), { depth: h, bevelEnabled: false, steps: 1 });
        g.rotateX(-Math.PI / 2);
        const capCount = g.groups[0]?.count ?? 0;
        const pos = g.getAttribute('position');
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          const c = i < capCount ? roof : wall;
          const ao = i < capCount ? 1 : 0.62 + 0.38 * Math.min(1, y / h); // darker near the ground
          col[i * 3] = c.r * ao; col[i * 3 + 1] = c.g * ao; col[i * 3 + 2] = c.b * ao;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.clearGroups();
        geos.push(g);
      }
    }
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.rise(mesh, 0.1);
    this.scene.add(mesh);
  }

  private addTrees(rings: Ring[][]) {
    const rand = rng(99);
    const spots: EN[] = [];
    const zones = [...this.zones.values()].map((z) => z.ring);
    for (const r of rings) {
      const ring = r[0].map(([lng, lat]) => this.proj.en(lng, lat));
      const n = Math.min(240, Math.floor(area(ring) / 170));
      // Festival grounds stay clear: people stand there, not trees.
      spots.push(...scatter(ring, n, rand, 1).filter(([x, y]) => !zones.some((z) => inside(z, x, y))));
      if (spots.length > 2400) break;
    }
    if (!spots.length) return;
    const canopyG = new THREE.IcosahedronGeometry(2.3, 0).translate(0, 4.4, 0);
    const trunkG = new THREE.CylinderGeometry(0.22, 0.34, 3.2, 5).translate(0, 1.6, 0);
    const canopy = new THREE.InstancedMesh(canopyG, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), spots.length);
    const trunk = new THREE.InstancedMesh(trunkG, this.mat('#6b4a32'), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    spots.forEach(([e, n], i) => {
      const k = 0.65 + rand() * 0.8;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      m.compose(p.set(e, 0, -n), q, s.set(k, k * (0.85 + rand() * 0.4), k));
      canopy.setMatrixAt(i, m);
      trunk.setMatrixAt(i, m);
      canopy.setColorAt(i, c.set(CANOPY[Math.floor(rand() * CANOPY.length)]));
    });
    for (const t of [canopy, trunk]) { t.castShadow = true; t.receiveShadow = true; this.rise(t, 0.35); this.scene.add(t); }
  }

  // ───────────────────────────────────────────── zones

  private buildZones() {
    const curtainShader = {
      vertexShader: `varying float vH; void main() { vH = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uPulse; varying float vH;
        void main() {
          float a = pow(1.0 - vH, 1.7) * uOpacity;
          a *= 0.82 + 0.18 * sin(vH * 16.0 - uTime * 2.6);
          a *= 1.0 - uPulse * 0.55 * (0.5 + 0.5 * sin(uTime * 3.4));
          gl_FragColor = vec4(uColor * (1.15 + (1.0 - vH) * 0.7), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    };
    for (const z of this.bundle.zones) {
      const ringLL = closeRing(z.polygon);
      const ring = ringLL.map(([lng, lat]) => this.proj.en(lng, lat));
      const fill = new THREE.Mesh(new THREE.ShapeGeometry(this.shape([ringLL])).rotateX(-Math.PI / 2).translate(0, 0.35, 0),
        new THREE.MeshBasicMaterial({ color: '#2fe09b', transparent: true, opacity: 0.2, depthWrite: false }));
      fill.userData['zoneId'] = z.id;
      fill.renderOrder = 1;

      const pos: number[] = [], uv: number[] = [];
      for (let i = 0; i < ring.length - 1; i++) {
        const [a, b] = [ring[i], ring[i + 1]];
        const quad = [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]] as const;
        for (const [p, v] of quad) { pos.push(p[0], 0.3 + v * 3.2, -p[1]); uv.push(0, v); }
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      cg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const curtainMat = new THREE.ShaderMaterial({
        ...curtainShader,
        uniforms: { uColor: { value: new THREE.Color('#2fe09b') }, uOpacity: { value: 0.62 }, uTime: { value: 0 }, uPulse: { value: 0 } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      });
      const curtain = new THREE.Mesh(cg, curtainMat);
      curtain.renderOrder = 3;
      const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring.map(([e, n]) => new THREE.Vector3(e, 0.45, -n))),
        new THREE.LineBasicMaterial({ color: '#2fe09b', transparent: true, opacity: 0.95 }));
      this.scene.add(fill, curtain, edge);

      const stageVenue = this.bundle.venues.find((v) => v.zoneId === z.id && v.kind === 'STAGE');
      const pool = this.crowdPool(z, ring, stageVenue);
      this.zones.set(z.id, { zone: z, ring, area: area(ring), fill, curtain, edge, curtainMat, pool, poolSize: pool.length / 2, stage: !!stageVenue });
    }
    this.addZoneDressing();
  }

  /** Stable random spots for people in a zone; at stages they gather towards the front. */
  private crowdPool(z: ZoneView, ring: EN[], stage?: VenueView): Float32Array {
    const rand = rng(hashString(z.id));
    const n = 700;
    const out = new Float32Array(n * 2);
    const b = bbox(ring);
    const st = stage ? this.proj.en(stage.lng, stage.lat) : null;
    const maxD = Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
    let k = 0, guard = n * 60;
    while (k < n && guard-- > 0) {
      const x = b.minX + 1.5 + rand() * (b.maxX - b.minX - 3), y = b.minY + 1.5 + rand() * (b.maxY - b.minY - 3);
      if (!inside(ring, x, y)) continue;
      if (st) {
        const d = Math.hypot(x - st[0], y - st[1]);
        if (d < 14 || rand() > Math.pow(1 - Math.min(1, d / maxD), 1.4)) continue;
      }
      out[k * 2] = x; out[k * 2 + 1] = y; k++;
    }
    return out.subarray(0, k * 2);
  }

  /** Tents on the camping, umbrellas on the beach, bean bags in the chill zone. */
  private addZoneDressing() {
    for (const z of this.bundle.zones) {
      const ring = closeRing(z.polygon).map(([lng, lat]) => this.proj.en(lng, lat));
      const rand = rng(hashString(z.code));
      const a = area(ring);
      if (z.kind === 'CAMPING') {
        const spots = scatter(ring, Math.min(420, Math.floor(a / 90)), rand, 3);
        const tent = new THREE.ConeGeometry(1.7, 1.6, 4).translate(0, 0.8, 0);
        this.instanced(tent, spots, rand, TENTS, 0.8, 1.4, true);
      } else if (z.kind === 'BEACH' || z.kind === 'CHILL') {
        const spots = scatter(ring, Math.min(z.kind === 'BEACH' ? 140 : 70, Math.floor(a / 160)), rand, 3);
        const top = new THREE.ConeGeometry(1.5, 0.55, 10).translate(0, 2.35, 0);
        const pole = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 4).translate(0, 1.15, 0);
        this.instanced(top, spots, rand, TENTS, 0.9, 1.2, true);
        this.instanced(pole, spots, rng(hashString(z.code)), ['#f4f4f0'], 0.9, 1.2, false);
      }
    }
  }

  private instanced(geo: THREE.BufferGeometry, spots: EN[], rand: () => number, colors: string[], min: number, max: number, shadow: boolean) {
    if (!spots.length) return;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.75, flatShading: true }), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    spots.forEach(([e, n], i) => {
      const k = min + rand() * (max - min);
      m.compose(p.set(e, 0, -n), q.setFromAxisAngle(up, rand() * Math.PI), s.set(k, k, k));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(colors[Math.floor(rand() * colors.length)]));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.rise(mesh, 0.5);
    this.scene.add(mesh);
  }

  // ───────────────────────────────────────────── crowd

  private buildCrowdMeshes() {
    // Slightly larger than life so the crowd reads at festival scale.
    const g = new THREE.CapsuleGeometry(0.4, 1.4, 2, 6).translate(0, 1.1, 0);
    this.people = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.7 }), MAX_PEOPLE);
    this.people.count = 0;
    this.people.frustumCulled = false;
    const c = new THREE.Color(), rand = rng(7);
    for (let i = 0; i < MAX_PEOPLE; i++) this.people.setColorAt(i, c.set(PEOPLE_COLORS[Math.floor(rand() * PEOPLE_COLORS.length)]));
    this.scene.add(this.people);
  }

  private layoutPeople(density: Map<string, number>) {
    const wanted = [...this.zones.values()].map((s) => ({ s, n: Math.min(s.poolSize, Math.round(s.area * ((density.get(s.zone.id) ?? 0) / 100) * 0.022)) }));
    const total = wanted.reduce((a, w) => a + w.n, 0);
    const scale = total > MAX_PEOPLE ? MAX_PEOPLE / total : 1;
    const rand = rng(31);
    let k = 0;
    for (const { s, n } of wanted) {
      const d = density.get(s.zone.id) ?? 0;
      const count = Math.floor(n * scale);
      for (let i = 0; i < count && k < MAX_PEOPLE; i++, k++) {
        const o = k * 5;
        this.peopleData[o] = s.pool[i * 2];
        this.peopleData[o + 1] = -s.pool[i * 2 + 1];
        this.peopleData[o + 2] = 0.88 + rand() * 0.24; // height variation
        this.peopleData[o + 3] = rand() * Math.PI * 2; // phase
        this.peopleData[o + 4] = s.stage && d > 35 ? 0.16 + rand() * 0.16 : 0.03; // jumping at stages
      }
    }
    this.peopleCount = k;
    this.people.count = k;
    this.animatePeople(true);
  }

  private animatePeople(force = false) {
    if (!this.peopleCount) return;
    if (!force && this.opts.reducedMotion) return;
    const arr = this.people.instanceMatrix.array as Float32Array;
    const t = this.opts.reducedMotion ? 0 : this.time;
    for (let i = 0; i < this.peopleCount; i++) {
      const o = i * 5, m = i * 16, s = this.peopleData[o + 2];
      const y = Math.max(0, Math.sin(t * 6.2 + this.peopleData[o + 3])) * this.peopleData[o + 4];
      arr[m] = s; arr[m + 1] = 0; arr[m + 2] = 0; arr[m + 3] = 0;
      arr[m + 4] = 0; arr[m + 5] = s; arr[m + 6] = 0; arr[m + 7] = 0;
      arr[m + 8] = 0; arr[m + 9] = 0; arr[m + 10] = s; arr[m + 11] = 0;
      arr[m + 12] = this.peopleData[o]; arr[m + 13] = y; arr[m + 14] = this.peopleData[o + 1]; arr[m + 15] = 1;
    }
    this.people.instanceMatrix.needsUpdate = true;
  }

  // ───────────────────────────────────────────── heat layer

  private buildHeat() {
    const s = this.site, pad = 60;
    const w = s.maxX - s.minX + pad * 2, d = s.maxY - s.minY + pad * 2;
    this.heatCanvas.width = 256;
    this.heatCanvas.height = Math.max(64, Math.round((256 * d) / w));
    this.heatTex = new THREE.CanvasTexture(this.heatCanvas);
    this.heatTex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: this.heatTex, transparent: true, depthWrite: false, opacity: 0.9 });
    this.heat = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
    this.heat.position.set((s.minX + s.maxX) / 2, 0.5, -(s.minY + s.maxY) / 2);
    this.heat.renderOrder = 2;
    this.scene.add(this.heat);
  }

  /** Rasterise zone densities, blur them, then colour with the density ramp. */
  private paintHeat(density: Map<string, number>) {
    const c = this.heatCanvas, ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const s = this.site, pad = 60;
    const w = s.maxX - s.minX + pad * 2, d = s.maxY - s.minY + pad * 2;
    ctx.clearRect(0, 0, c.width, c.height);
    for (const st of this.zones.values()) {
      ctx.fillStyle = `rgba(0,0,0,${(density.get(st.zone.id) ?? 0) / 100})`;
      ctx.beginPath();
      st.ring.forEach(([e, n], i) => {
        const x = ((e - s.minX + pad) / w) * c.width, y = ((s.maxY + pad - n) / d) * c.height;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.fill();
    }
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const n = c.width * c.height;
    let grid: Float32Array = new Float32Array(n);
    for (let i = 0; i < n; i++) grid[i] = img.data[i * 4 + 3] / 255;
    for (let pass = 0; pass < 3; pass++) grid = boxBlur(grid, c.width, c.height, 5);
    for (let i = 0; i < n; i++) {
      const v = grid[i];
      const [r, g, b] = rampRgb(v * 100);
      const a = Math.min(1, Math.max(0, (v - 0.03) / 0.25)) * (0.25 + v * 0.55);
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
    this.heatTex.needsUpdate = true;
  }

  // ───────────────────────────────────────────── venues

  private buildVenues() {
    for (const v of this.bundle.venues) {
      const zone = this.bundle.zones.find((z) => z.id === v.zoneId);
      const [vx, vz] = this.proj.xz(v.lng, v.lat);
      const [zx, zz] = zone ? this.proj.xz(zone.centerLng, zone.centerLat) : [0, 0];
      const face = Math.atan2(zx - vx, zz - vz);
      let top = 3;
      const g = new THREE.Group();
      if (v.kind === 'STAGE' && v.footprint?.length) top = this.stage(g, v, zone);
      else if (v.footprint?.length) top = this.footprintBox(g, v);
      else {
        g.position.set(vx, 0, vz);
        g.rotation.y = face;
        top = this.smallVenue(g, v);
      }
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).userData['beam']) { o.castShadow = true; o.receiveShadow = true; } });
      this.venueTops.set(v.id, top);
      this.rise(g, 0.6 + Math.random() * 0.5);
      this.scene.add(g);
    }
  }

  /** A real-looking stage: deck, truss, roof, LED wall, PA stacks and moving light beams. */
  private stage(g: THREE.Group, v: VenueView, zone?: ZoneView): number {
    const fp = closeRing(v.footprint!).slice(0, -1).map(([lng, lat]) => this.proj.en(lng, lat));
    const [p0, p1, p2] = fp;
    const u: EN = [p1[0] - p0[0], p1[1] - p0[1]], w: EN = [p2[0] - p1[0], p2[1] - p1[1]];
    const lu = Math.hypot(...u), lw = Math.hypot(...w);
    const c: EN = [fp.reduce((a, p) => a + p[0], 0) / fp.length, fp.reduce((a, p) => a + p[1], 0) / fp.length];
    const zc: EN = zone ? this.proj.en(zone.centerLng, zone.centerLat) : [c[0], c[1] - 1];
    const f: EN = [zc[0] - c[0], zc[1] - c[1]];
    const pu = (f[0] * u[0] + f[1] * u[1]) / lu, pw = (f[0] * w[0] + f[1] * w[1]) / lw;
    const front: EN = Math.abs(pw) >= Math.abs(pu) ? [(w[0] / lw) * Math.sign(pw || 1), (w[1] / lw) * Math.sign(pw || 1)] : [(u[0] / lu) * Math.sign(pu), (u[1] / lu) * Math.sign(pu)];
    const W = Math.abs(pw) >= Math.abs(pu) ? lu : lw, D = Math.abs(pw) >= Math.abs(pu) ? lw : lu;
    const H = Math.max(9, v.heightM);
    g.position.set(c[0], 0, -c[1]);
    g.rotation.y = Math.atan2(front[0], -front[1]);

    g.add(this.box(W, 1.8, D, '#2b2d33', 0, 0.9, 0));
    g.add(this.box(W * 0.94, H * 0.62, 0.8, '#17181c', 0, 1.8 + H * 0.31, -D / 2 + 0.6));
    for (const [x, z] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]]) g.add(this.box(0.7, H, 0.7, '#a3a9b2', x * 0.98, H / 2, z * 0.98, 0.6, 0.4));
    g.add(this.box(W * 1.06, 0.9, D * 1.05, '#202227', 0, H + 0.45, 0));
    g.add(this.box(W * 1.06, 0.5, 0.5, '#a3a9b2', 0, H - 0.3, D / 2, 0.6, 0.4));
    for (const x of [-1, 1]) {
      g.add(this.box(2.6, 6.5, 2.2, '#111216', x * (W / 2 + 2.4), 3.25, D / 2 - 1.6));
      g.add(this.box(2.2, 4.6, 1.6, '#16171b', x * (W / 2 - 1.4), H - 3.2, D / 2 - 0.2));
    }
    // LED wall: a small canvas repainted a few times per second.
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 128;
    const ctx = cv.getContext('2d')!;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.86, H * 0.52), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    screen.position.set(0, 1.8 + H * 0.33, -D / 2 + 1.05);
    screen.userData['beam'] = true;
    g.add(screen);
    this.screens.push({ ctx, tex, hue: this.screens.length * 140 });
    this.paintScreens();

    const beamGeo = new THREE.ConeGeometry(7, 46, 20, 1, true).translate(0, -23, 0);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: BEAMS[i % BEAMS.length], transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.userData['beam'] = true;
      const pivot = new THREE.Group();
      pivot.position.set((i / (n - 1) - 0.5) * W * 0.9, H - 0.4, D / 2);
      pivot.rotation.x = -0.75; // tilt towards the crowd
      pivot.add(mesh);
      mesh.renderOrder = 4;
      g.add(pivot);
      this.beams.push({ mesh, base: (i / (n - 1) - 0.5) * 0.9, speed: 0.6 + (i % 3) * 0.25, phase: i * 1.3 });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshBasicMaterial({ color: BEAMS[i % BEAMS.length], toneMapped: false }));
      lamp.position.copy(pivot.position);
      lamp.userData['beam'] = true;
      g.add(lamp);
    }
    return H + 4;
  }

  private footprintBox(g: THREE.Group, v: VenueView): number {
    const h = Math.max(3, v.heightM);
    const ring = closeRing(v.footprint!);
    const color = v.kind === 'MEDICAL' ? '#f6f6f2' : '#cfc8bb';
    const geo = new THREE.ExtrudeGeometry(this.shape([ring]), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2);
    g.add(new THREE.Mesh(geo, this.mat(color)));
    if (v.kind === 'MEDICAL') {
      const [cx, cz] = this.proj.xz(v.lng, v.lat);
      g.add(this.box(6, 0.3, 1.6, '#e5243f', cx, h + 0.2, cz), this.box(1.6, 0.3, 6, '#e5243f', cx, h + 0.2, cz));
    }
    return h + 3;
  }

  private smallVenue(g: THREE.Group, v: VenueView): number {
    switch (v.kind) {
      case 'MEDICAL':
        g.add(this.box(5, 2.6, 5, '#f6f6f2', 0, 1.3, 0), this.roof(4.2, 1.6, '#ffffff', 2.6));
        g.add(this.box(3.2, 0.25, 0.9, '#e5243f', 0, 4.3, 0), this.box(0.9, 0.25, 3.2, '#e5243f', 0, 4.3, 0));
        return 6;
      case 'INFO':
        g.add(this.box(3.4, 2.6, 3.4, '#f4f2ea', 0, 1.3, 0), this.box(4.4, 0.35, 4.4, '#d6f33c', 0, 2.8, 0));
        return 5;
      case 'WATER': {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 2.3, 16).translate(0, 1.15, 0), this.mat('#2f86e0', 0.3));
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.25, 16).translate(0, 2.4, 0), this.mat('#e8f2ff'));
        g.add(tank, cap);
        return 5;
      }
      case 'TOILET':
        for (let i = 0; i < 4; i++) g.add(this.box(1.25, 2.3, 1.25, '#2f7fd8', (i - 1.5) * 1.4, 1.15, 0), this.box(1.3, 0.12, 1.3, '#f2f4f7', (i - 1.5) * 1.4, 2.36, 0));
        return 5;
      case 'BAR':
        g.add(this.box(7, 2.6, 3.6, '#8a5a3c', 0, 1.3, 0), this.box(8, 0.35, 4.6, '#ffc93d', 0, 2.85, 0), this.box(7.4, 1.1, 0.5, '#6d4630', 0, 0.55, 2.1));
        return 5;
      case 'FOOD':
        for (let i = 0; i < 3; i++) {
          const col = ['#ff6b6b', '#ffd93d', '#4dabf7'][i];
          g.add(this.box(2.4, 2.5, 5.4, col, (i - 1) * 4.2, 1.45, 0), this.box(2.2, 1.6, 1.6, '#f1f1ee', (i - 1) * 4.2, 1.0, 3.4));
        }
        return 5;
      case 'ENTRANCE':
        g.add(this.box(1.3, 6.5, 1.3, '#26282e', -6, 3.25, 0), this.box(1.3, 6.5, 1.3, '#26282e', 6, 3.25, 0), this.box(13.5, 1.6, 1.1, '#d6f33c', 0, 6.4, 0));
        for (let i = 0; i < 5; i++) g.add(this.box(0.8, 1.1, 0.8, '#ff8a3d', (i - 2) * 2.2, 0.55, 2.4));
        return 9;
      case 'EXIT':
        g.add(this.box(0.25, 3, 0.25, '#9aa0a8', 0, 1.5, 0), this.box(2.4, 1.1, 0.25, '#2fe09b', 0, 3.2, 0));
        return 5;
      case 'SECURITY':
        g.add(this.box(3, 2.6, 2.6, '#3d4f6b', 0, 1.3, 0), this.box(0.5, 0.5, 0.5, '#4d9bff', 0, 2.85, 0));
        return 5;
      case 'CHARGING':
        g.add(this.box(1.6, 2.2, 0.9, '#22b8cf', 0, 1.1, 0), this.box(1.7, 0.2, 1.0, '#e6faff', 0, 2.3, 0));
        return 4;
      case 'LOCKER':
        g.add(this.box(4.2, 2.1, 1, '#8a929c', 0, 1.05, 0));
        return 4;
      default:
        g.add(this.box(2.5, 2.5, 2.5, '#cfc8bb', 0, 1.25, 0));
        return 4;
    }
  }

  private paintScreens() {
    for (const s of this.screens) {
      const { ctx } = s;
      const w = ctx.canvas.width, h = ctx.canvas.height, t = this.time;
      const hue = (s.hue + t * 40) % 360;
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, `hsl(${hue}, 90%, 55%)`);
      grad.addColorStop(1, `hsl(${(hue + 80) % 360}, 90%, 45%)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(10,10,14,0.55)';
      const bars = 24;
      for (let i = 0; i < bars; i++) {
        const v = 0.25 + 0.75 * Math.abs(Math.sin(t * (2 + (i % 5) * 0.6) + i * 0.7));
        ctx.fillRect((i * w) / bars + 2, h - v * h * 0.8, w / bars - 4, v * h * 0.8);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SAFEWAVE', w / 2, 30);
      s.tex.needsUpdate = true;
    }
  }

  // ───────────────────────────────────────────── helpers

  private rise(o: THREE.Object3D, delay: number) {
    if (this.opts.reducedMotion) return;
    o.scale.y = 0.001;
    this.grow.push({ o, t0: this.time + delay });
  }

  private shape(rings: Ring[]): THREE.Shape {
    const toV = (r: Ring) => closeRing(r).slice(0, -1).map(([lng, lat]) => { const [e, n] = this.proj.en(lng, lat); return new THREE.Vector2(e, n); });
    const s = new THREE.Shape(toV(rings[0]));
    for (const hole of rings.slice(1)) s.holes.push(new THREE.Path(toV(hole)));
    return s;
  }

  private mat(color: string, roughness = 0.82, metalness = 0): THREE.MeshStandardMaterial {
    const key = `${color}|${roughness}|${metalness}`;
    let m = this.mats.get(key);
    if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness, metalness }); this.mats.set(key, m); }
    return m;
  }

  private box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, roughness = 0.82, metalness = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color, roughness, metalness));
    m.position.set(x, y, z);
    return m;
  }

  private roof(r: number, h: number, color: string, y: number) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4).rotateY(Math.PI / 4).translate(0, y + h / 2, 0), this.mat(color));
    return m;
  }

  private gradientTexture(stops: string[]): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 2; c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** Large soft patches of meadow, dry grass and soil for the land around the town. */
  private patchTexture(): THREE.Texture {
    const N = 256;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#a9b675';
    ctx.fillRect(0, 0, N, N);
    const rand = rng(17);
    const tones = ['#9fb06a', '#b7bd7f', '#c2b98a', '#93a862', '#adb87c', '#bfb383'];
    for (let i = 0; i < 70; i++) {
      const x = rand() * N, y = rand() * N, r = 18 + rand() * 60;
      for (const [dx, dy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) {
        const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        const t = tones[Math.floor(rand() * tones.length)];
        g.addColorStop(0, t + 'cc');
        g.addColorStop(1, t + '00');
        ctx.fillStyle = g;
        ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** Fine speckle so grass, sand and soil don't look like flat paint. */
  private noiseTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(128, 128);
    const rand = rng(5);
    for (let i = 0; i < 128 * 128; i++) {
      const v = 215 + rand() * 40;
      img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** Seamless normal map built from a few sine waves: gives the sea moving sun glints. */
  private waterNormals(): THREE.Texture {
    const N = 256;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(N, N);
    const waves = [[3, 1, 0.9], [1, 4, 0.7], [5, -2, 0.45], [-2, 7, 0.3], [9, 3, 0.18]];
    const h = (x: number, y: number) => waves.reduce((a, [kx, ky, amp]) => a + amp * Math.sin(((kx * x + ky * y) / N) * Math.PI * 2), 0);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
        const nx = -dx * 2.2, ny = -dy * 2.2, nz = 1;
        const l = Math.hypot(nx, ny, nz);
        const i = (y * N + x) * 4;
        img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
        img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
        img.data[i + 2] = ((nz / l) * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const k = 1 / (r * 2 + 1);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc * k;
      acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function rampRgb(d: number): [number, number, number] {
  const hex = densityHex(d);
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}
