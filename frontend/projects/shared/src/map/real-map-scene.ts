import type * as GeoJSON from 'geojson';
import maplibregl, { GeoJSONSource, LngLatBoundsLike, Map as MlMap, StyleSpecification } from 'maplibre-gl';
import type { LngLat, MapBundle, ZoneView } from '../api/models';
import type { SiteScene, SiteObjectsLayer } from './site-layer';
import { closeRing, densityRgb, hashString, inside, rng, scatter, Projector } from './geo';

/** GeoJSON shapes of the offline basemap (OpenStreetMap-derived, bundled with the app). */
type Ring = LngLat[];
interface BaseFeature {
  type?: 'Feature';
  properties: { kind?: string; tier?: string; h?: number };
  geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] } | { type: 'LineString'; coordinates: LngLat[] };
}
export interface Basemap { features: BaseFeature[] }

/**
 * Older / budget phones (few cores or little memory): render at a lower pixel ratio and keep the 3D
 * scene static (no ferris wheel or stage beams), so panning stays smooth.
 */
const LOW_END = typeof navigator !== 'undefined'
  && ((navigator.hardwareConcurrency ?? 8) <= 4 || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 3);

export interface SceneOptions { interactive: boolean; compact: boolean; pitch: number; reducedMotion: boolean }
export interface SceneCallbacks {
  /** Click (not drag) on the map: ground position and the zone under it, if any. */
  click(lat: number, lng: number, zoneId: string | null): void;
  /** The camera moved or the view resized: HTML overlays need re-positioning. */
  viewChanged(): void;
}

type FC = GeoJSON.FeatureCollection;

/** The 3D scene of the festival grounds (tools/build_site.py), fetched once per page. */
const SCENE_URL = 'assets/maps/costinesti-scene.json';
let sceneData: Promise<SiteScene | null> | null = null;
const loadSceneData = () => (sceneData ??= fetch(new URL(SCENE_URL, document.baseURI))
  .then((r) => (r.ok ? (r.json() as Promise<SiteScene>) : null))
  .catch(() => { sceneData = null; return null; }));
const EMPTY: FC = { type: 'FeatureCollection', features: [] };

/** Night palette, tuned to sit inside the dark SAFEWAVE UI. */
const C = {
  land: '#1b1e24', green: '#1c3226', sand: '#3a3326', site: '#2b2721', plaza: '#352f26',
  sea: '#0a2236', coast: '#1e5f80',
  casing: '#111216', major: '#535a6b', minor: '#3d424e', path: '#353943', walk: '#c2a564',
  building: '#3a404d', stage: '#8b7bff', venue: '#3a3f4b', route: '#d6f33c',
};

const hex = (d: number) => { const [r, g, b] = densityRgb(d); return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`; };

/**
 * The festival map on MapLibre GL: a real, georeferenced (1:1) map of Costinești drawn from the
 * bundled OpenStreetMap extract, so it works offline and needs no third-party tile server.
 * Buildings and stages are extruded in 3D when the map is tilted; crowd zones are coloured by
 * live density, with a heat layer, an animated walking route and a pulse on flagged zones.
 *
 * Exposes the same API the old three.js scene had, so FestivalMapComponent and its HTML markers
 * work unchanged.
 */
export class FestivalScene {
  private readonly map: MlMap;
  private readonly proj: Projector;
  private readonly bounds: [[number, number], [number, number]];
  private ready = false;
  private queue: (() => void)[] = [];
  private raf = 0;
  private disposed = false;
  private flagged = new Set<string>();
  private routeOn = false;
  private dashStep = 0;
  private lastTick = 0;
  private orbiting = false;
  private userMoved = false;
  private site3d = false;
  private objects?: SiteObjectsLayer;

  constructor(private readonly host: HTMLElement, private readonly bundle: MapBundle, private readonly opts: SceneOptions,
              private readonly cb: SceneCallbacks) {
    const f = bundle.festival;
    this.proj = new Projector(f.centerLat, f.centerLng);
    // Frame the festival core; parking, camping and the beach sit around it.
    const core = bundle.zones.filter((z) => !['PARKING', 'CAMPING', 'BEACH_CLUB'].includes(z.code) && !['CAMPING', 'BEACH'].includes(z.kind));
    const pts = (core.length ? core : bundle.zones).flatMap((z) => z.polygon);
    const lngs = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    this.bounds = pts.length
      ? [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]]
      : [[f.centerLng - 0.004, f.centerLat - 0.003], [f.centerLng + 0.004, f.centerLat + 0.003]];

    this.map = new maplibregl.Map({
      container: host,
      style: this.style(),
      bounds: this.bounds as LngLatBoundsLike,
      fitBoundsOptions: { padding: this.padding() },
      pitch: opts.pitch > 0 ? Math.min(60, opts.pitch) : 0,
      bearing: opts.pitch > 0 ? -17 : 0,
      interactive: opts.interactive,
      attributionControl: false,
      maxPitch: 65,
      minZoom: 13.5,
      maxZoom: 20,
      maxBounds: [[f.centerLng - 0.05, f.centerLat - 0.035], [f.centerLng + 0.05, f.centerLat + 0.035]],
      dragRotate: opts.interactive,
      pitchWithRotate: opts.interactive,
      fadeDuration: 0,
      pixelRatio: Math.min(window.devicePixelRatio || 1, LOW_END ? 1.25 : opts.compact ? 1.5 : 2),
    });
    const canvas = this.map.getCanvas();
    canvas.setAttribute('aria-label', `Map of ${f.name}`);
    canvas.style.outline = 'none';

    this.map.on('load', () => {
      this.ready = true;
      // Re-fit once the bearing is applied, so the site sits in the middle of the rotated view.
      this.frame(0);
      this.setZones();
      this.setVenues();
      this.queue.splice(0).forEach((fn) => fn());
      this.tick();
      this.cb.viewChanged();
    });
    this.map.on('move', () => this.cb.viewChanged());
    this.map.on('resize', () => {
      // A card that was laid out after the map started (or resized) gets re-framed until the user takes over.
      if (!this.userMoved) this.frame(0);
      this.cb.viewChanged();
    });
    for (const ev of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) {
      this.map.on(ev, (e: { originalEvent?: Event }) => { if (e.originalEvent) this.userMoved = true; });
    }
    this.map.on('click', (e) => {
      const hit = this.map.queryRenderedFeatures(e.point, { layers: ['zone-fill'] })[0];
      this.cb.click(e.lngLat.lat, e.lngLat.lng, (hit?.properties?.['id'] as string | undefined) ?? null);
    });
    if (opts.interactive) {
      this.map.on('mousemove', 'zone-fill', () => (canvas.style.cursor = 'pointer'));
      this.map.on('mouseleave', 'zone-fill', () => (canvas.style.cursor = ''));
    }
  }

  // ───────────────────────────────────────────── public API

  /** Adds the streets, buildings, beach, greenery and sea once the basemap file arrives. */
  setBasemap(b: Basemap) {
    this.whenReady(() => {
      const features = b.features.map((x) => ({ ...x, type: 'Feature' as const }));
      const sea = features.filter((x) => x.properties.kind === 'sea');
      (this.map.getSource('base') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [...features, ...this.seaBeyond(sea)] } as FC);
    });
  }

  /**
   * The detailed festival site (Nibiru 2026 plan, 1:1): ground surfaces, paths, courts and parking
   * markings in 2D; stages, stalls, rides, planets, trees, tents, cars and the fence in 3D; lamp glows.
   */
  setSite(site: { features: unknown[] }) {
    this.whenReady(() => (this.map.getSource('site') as GeoJSONSource).setData(site as FC));
    this.load3d();
  }

  /**
   * The grounds in real 3D (three.js, loaded on demand): textured ground under the crowd layers,
   * lit structures and models above. Without it the flat site plan above still shows everything.
   */
  private load3d() {
    if (this.site3d) return;
    this.site3d = true;
    Promise.all([import('./site-layer'), loadSceneData()]).then(([m, data]) => {
      if (this.disposed || !data) return;
      this.whenReady(() => {
        try {
          const { ground, objects } = m.createSiteLayers(data, !this.opts.reducedMotion && !LOW_END);
          this.map.addLayer(ground, 'site-mark');
          this.map.addLayer(objects, 'venues');
          this.objects = objects;
        } catch (e) {
          console.warn('3D site layer unavailable', e);
        }
      });
    }).catch(() => { this.site3d = false; });
  }

  /** Live crowd: zone colours, the heat layer and the pulse on flagged zones. */
  setCrowd(density: Map<string, number>, flagged: Set<string>, selected: string | null) {
    this.flagged = flagged;
    // Live updates arrive every few seconds; skip the GPU work when nothing visible changed.
    const key = this.bundle.zones.map((z) => `${Math.round((density.get(z.id) ?? 0) * 100)}${flagged.has(z.id) ? '!' : ''}`).join(',') + '|' + selected;
    if (key === this.crowdKey) return;
    this.crowdKey = key;
    this.whenReady(() => {
      for (const z of this.bundle.zones) {
        const d = density.get(z.id) ?? 0;
        this.map.setFeatureState({ source: 'zones', id: hashString(z.id) }, { color: hex(d), sel: z.id === selected, flag: flagged.has(z.id) });
      }
      (this.map.getSource('heat') as GeoJSONSource).setData(this.heatPoints(density));
    });
  }

  private crowdKey = '';

  setHeatVisible(v: boolean) { this.whenReady(() => this.map.setLayoutProperty('heat', 'visibility', v ? 'visible' : 'none')); }

  /** Screen position (CSS px inside the host) of a ground point. */
  toScreen(lng: number, lat: number, _height = 0): { x: number; y: number; depth: number; visible: boolean } {
    const p = this.map.project([lng, lat]);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const visible = p.x > -40 && p.x < w + 40 && p.y > -40 && p.y < h + 40;
    return { x: p.x, y: p.y, depth: h - p.y, visible };
  }

  venueTop(_id: string): number { return 0; }

  /** Roughly the camera distance in metres (used to declutter markers when zoomed out). */
  distance(): number { return 400 * Math.pow(2, 17 - this.map.getZoom()); }

  flyTo(lat: number, lng: number, zoom = 17.6) {
    this.map.flyTo({ center: [lng, lat], zoom: Math.min(19, zoom), duration: this.dur(1100), essential: true });
  }

  flyToZone(zoneId: string) {
    const z = this.bundle.zones.find((x) => x.id === zoneId);
    if (z) this.fit(z.polygon, 1000);
  }

  recenter() { this.frame(this.dur(1000)); }

  /** Frame the festival core: fit it flat, then tilt. Fitting with pitch leaves the site tiny in short cards. */
  private frame(ms: number) {
    const pitch = this.map.getPitch(), bearing = this.map.getBearing();
    const cam = this.map.cameraForBounds(this.bounds as LngLatBoundsLike, { padding: this.padding(), bearing, pitch: 0 });
    if (!cam) return;
    const wide = this.host.clientWidth > this.host.clientHeight;
    const zoom = (cam.zoom ?? this.map.getZoom()) + (pitch > 0 ? (wide ? 0.25 : -0.3) : 0);
    if (ms > 0) this.map.easeTo({ center: cam.center, zoom, pitch, bearing, duration: ms });
    else this.map.jumpTo({ center: cam.center, zoom, pitch, bearing });
  }

  setRoute(points: LngLat[] | null) {
    this.routeOn = !!points?.length;
    this.whenReady(() => (this.map.getSource('route') as GeoJSONSource).setData(points?.length
      ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } } as GeoJSON.Feature
      : EMPTY));
  }

  /**
   * Closed zones and walkways (set by organizers): barrier tape (red and white) along closed paths
   * and a red outline with a light red fill on closed zones. Navigation routes around them.
   */
  setClosures(paths: LngLat[][], rings: LngLat[][]) {
    const features: GeoJSON.Feature[] = [
      ...paths.filter((p) => p.length >= 2).map((p) => ({ type: 'Feature' as const, properties: { k: 'path' }, geometry: { type: 'LineString' as const, coordinates: p } })),
      ...rings.filter((r) => r.length >= 3).map((r) => ({ type: 'Feature' as const, properties: { k: 'zone' }, geometry: { type: 'Polygon' as const, coordinates: [closeRing(r)] } })),
    ];
    this.whenReady(() => (this.map.getSource('closures') as GeoJSONSource).setData({ type: 'FeatureCollection', features }));
  }

  /**
   * Follow mode for live navigation: the camera trails the walker, tilted and turned the way they
   * are walking (when the heading is known), with the walker in the lower part of the screen.
   * MapLibre turns the short way round (355° → 5° is a 10° turn).
   */
  follow(lat: number, lng: number, headingDeg: number | null, radius = 150, ms = 850) {
    const zoom = Math.min(19.5, 17 - Math.log2(radius / 400));
    this.userMoved = true;
    this.map.easeTo({
      center: [lng, lat], zoom, pitch: 60, bearing: headingDeg ?? this.map.getBearing(),
      offset: [0, Math.round(this.host.clientHeight * 0.2)], duration: this.dur(ms), essential: true,
    });
  }

  flyToRoute(points: LngLat[]) { if (points.length) this.fit(points, 1100, { top: 170, bottom: 260, left: 50, right: 50 }); }

  zoomBy(factor: number) { this.map.easeTo({ zoom: this.map.getZoom() - Math.log2(factor), duration: this.dur(350) }); }

  toggleTilt() {
    const flat = this.map.getPitch() < 10;
    this.map.easeTo({ pitch: flat ? 55 : 0, bearing: flat ? -17 : 0, duration: this.dur(700) });
  }

  /** Slowly turns the camera around the site (decorative backgrounds). */
  orbit(on = true) {
    this.orbiting = on && !this.opts.reducedMotion;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.map.remove();
  }

  // ───────────────────────────────────────────── internals

  private whenReady(fn: () => void) { if (this.ready) fn(); else this.queue.push(fn); }
  private dur(ms: number) { return this.opts.reducedMotion ? 0 : ms; }
  /** Leave room for the overlays (search, sheets) on tall maps; keep short cards tight. */
  private padding() {
    if (this.opts.compact) return 16;
    const h = this.host.clientHeight || 600;
    return { top: Math.round(h * 0.14), bottom: Math.round(h * 0.1), left: 10, right: 10 };
  }

  private fit(points: LngLat[], ms: number, padding: number | { top: number; bottom: number; left: number; right: number } = this.opts.compact ? 20 : 90) {
    const lngs = points.map((p) => p[0]), lats = points.map((p) => p[1]);
    this.map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding, duration: this.dur(ms), maxZoom: 18.4, pitch: this.map.getPitch(), bearing: this.map.getBearing() });
  }

  /** Slow animation loop: route dashes and the flagged-zone pulse (paused when nothing moves). */
  private readonly tick = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    const now = performance.now();
    if (this.orbiting && !document.hidden) this.map.setBearing(this.map.getBearing() + 0.035);
    if (this.opts.reducedMotion || now - this.lastTick < 90 || document.hidden) return;
    this.lastTick = now;
    if (this.objects?.tick(now)) this.map.triggerRepaint();
    if (this.routeOn) {
      this.dashStep = (this.dashStep + 1) % DASHES.length;
      this.map.setPaintProperty('route-flow', 'line-dasharray', DASHES[this.dashStep]);
    }
    if (this.flagged.size) {
      const a = 0.35 + 0.35 * Math.sin(now / 260);
      this.map.setPaintProperty('zone-glow', 'line-opacity', ['case', ['boolean', ['feature-state', 'flag'], false], a, 0.28]);
    }
  };

  private setZones() {
    const features = this.bundle.zones.map((z) => ({
      type: 'Feature' as const, id: hashString(z.id), properties: { id: z.id, name: z.name },
      geometry: { type: 'Polygon' as const, coordinates: [closeRing(z.polygon)] },
    }));
    (this.map.getSource('zones') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
  }

  private setVenues() {
    const features = this.bundle.venues.filter((v) => v.footprint?.length).map((v) => ({
      type: 'Feature' as const, properties: { kind: v.kind, h: Math.max(v.kind === 'STAGE' ? 9 : 3, v.heightM || 0) },
      geometry: { type: 'Polygon' as const, coordinates: [closeRing(v.footprint!)] },
    }));
    (this.map.getSource('venues') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
  }

  /** Points scattered inside each zone, weighted by its density, for the heatmap layer. */
  private heatPoints(density: Map<string, number>): FC {
    const features: GeoJSON.Feature[] = [];
    for (const z of this.bundle.zones) {
      const d = density.get(z.id) ?? 0;
      if (d < 5) continue;
      const ring = closeRing(z.polygon).map(([lng, lat]) => this.proj.en(lng, lat));
      const spots = scatter(ring, 40, rng(hashString(z.id)), 2).filter(([x, y]) => inside(ring, x, y));
      for (const [x, y] of spots) {
        const { lat, lng } = this.proj.lngLat(x, -y);
        features.push({ type: 'Feature', properties: { w: d / 100 }, geometry: { type: 'Point', coordinates: [lng, lat] } });
      }
    }
    return { type: 'FeatureCollection', features };
  }

  /** The basemap stops at its bounding box: continue the sea beyond it so it never ends in a hard edge. */
  private seaBeyond(sea: BaseFeature[]): GeoJSON.Feature[] {
    const g = sea[0]?.geometry;
    const ring = g?.type === 'Polygon' ? g.coordinates[0] : g?.type === 'MultiPolygon' ? g.coordinates[0][0] : null;
    if (!ring) return [];
    const lngs = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), maxLng = Math.max(...lngs);
    const coastAt = (pred: (p: LngLat) => boolean) => Math.min(...ring.filter(pred).map((p) => p[0]));
    const top = coastAt((p) => p[1] > maxLat - 0.0004), bottom = coastAt((p) => p[1] < minLat + 0.0004);
    const far = 0.2;
    const rect = (x0: number, y0: number, x1: number, y1: number): GeoJSON.Feature => ({
      type: 'Feature', properties: { kind: 'sea' }, geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] },
    });
    const out = [rect(maxLng - 0.00001, minLat, maxLng + far, maxLat)];
    if (Number.isFinite(top)) out.push(rect(top, maxLat - 0.00001, maxLng + far, maxLat + far));
    if (Number.isFinite(bottom)) out.push(rect(bottom, minLat - far, maxLng + far, minLat + 0.00001));
    return out;
  }

  private style(): StyleSpecification {
    const kind = (k: string) => ['==', ['get', 'kind'], k] as unknown as maplibregl.FilterSpecification;
    const tier = (t: string) => ['all', ['==', ['get', 'kind'], 'road'], ['==', ['coalesce', ['get', 'tier'], 'path'], t]] as unknown as maplibregl.FilterSpecification;
    const w = (z14: number, z18: number, z20 = z18 * 3) => ['interpolate', ['exponential', 1.6], ['zoom'], 14, z14, 18, z18, 20, z20] as unknown as number;
    return {
      version: 8,
      sources: {
        base: { type: 'geojson', data: EMPTY },
        zones: { type: 'geojson', data: EMPTY },
        venues: { type: 'geojson', data: EMPTY },
        heat: { type: 'geojson', data: EMPTY },
        route: { type: 'geojson', data: EMPTY, lineMetrics: true },
        closures: { type: 'geojson', data: EMPTY },
        site: { type: 'geojson', data: EMPTY, buffer: 64, tolerance: 0.2 },
      },
      light: { anchor: 'viewport', color: '#fff4e6', intensity: 0.45, position: [1.3, 200, 40] },
      layers: [
        { id: 'land', type: 'background', paint: { 'background-color': C.land } },
        { id: 'green', type: 'fill', source: 'base', filter: kind('green'), paint: { 'fill-color': C.green } },
        { id: 'sand', type: 'fill', source: 'base', filter: kind('sand'), paint: { 'fill-color': C.sand } },
        { id: 'site', type: 'fill', source: 'base', filter: kind('site'), paint: { 'fill-color': C.site } },
        { id: 'plaza', type: 'fill', source: 'base', filter: kind('plaza'), paint: { 'fill-color': C.plaza } },
        { id: 'sea', type: 'fill', source: 'base', filter: kind('sea'), paint: { 'fill-color': C.sea } },
        { id: 'coast', type: 'line', source: 'base', filter: kind('sea'), paint: { 'line-color': C.coast, 'line-width': 1.4, 'line-blur': 1.5, 'line-opacity': 0.8 } },
        // The detailed site plan: ground, surfaces, line markings and lamp glows.
        { id: 'site-ground', type: 'fill', source: 'site', filter: kind('site'), paint: { 'fill-color': '#24232a' } },
        { id: 'site-surf', type: 'fill', source: 'site', filter: ['==', ['get', 'k'], 's'] as unknown as maplibregl.FilterSpecification,
          paint: { 'fill-color': ['coalesce', ['get', 'c'], ['match', ['get', 't'],
            'grass', '#1d3a27', 'path', '#4b4335', 'plaza', '#564b39', 'terrace', '#463f35', 'concrete', '#30333a', 'sand', '#4f4533',
            'rail', '#2a2b30', 'arena', '#2c2939', 'camp', '#1b3323', 'lot', '#26292f', '#3a3a40']] } as never },
        { id: 'site-mark', type: 'line', source: 'site', filter: ['==', ['get', 'k'], 'l'] as unknown as maplibregl.FilterSpecification, minzoom: 16,
          paint: { 'line-color': '#d8dce6', 'line-opacity': 0.45, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 0.4, 19, 1.4] } as never },
        { id: 'site-lamp', type: 'circle', source: 'site', filter: kind('lamp'), minzoom: 15,
          paint: { 'circle-color': '#ffcf7a', 'circle-blur': 1, 'circle-opacity': 0.32, 'circle-pitch-alignment': 'map',
            'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 15, 2, 18, 14, 20, 52] } as never },
        // The festival grounds, outlined.
        { id: 'site-line', type: 'line', source: 'base', filter: kind('site'),
          paint: { 'line-color': '#d6f33c', 'line-width': 1.6, 'line-opacity': 0.45, 'line-dasharray': [3, 2] } },
        { id: 'road-casing', type: 'line', source: 'base', filter: ['all', kind('road'), ['in', ['get', 'tier'], ['literal', ['major', 'minor']]]] as unknown as maplibregl.FilterSpecification,
          layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.casing, 'line-width': w(3, 14) } },
        { id: 'road-path', type: 'line', source: 'base', filter: tier('path'), layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': C.path, 'line-width': w(0.6, 3) } },
        { id: 'road-minor', type: 'line', source: 'base', filter: tier('minor'), layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': C.minor, 'line-width': w(1.6, 10) } },
        { id: 'road-major', type: 'line', source: 'base', filter: tier('major'), layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': C.major, 'line-width': w(2.4, 14) } },
        // Festival walkways (the routing network): warm promenades.
        { id: 'walk', type: 'line', source: 'base', filter: tier('walk'), layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': C.walk, 'line-width': w(1.2, 8), 'line-opacity': 0.7 } },
        { id: 'heat', type: 'heatmap', source: 'heat', maxzoom: 20,
          paint: {
            'heatmap-weight': ['get', 'w'],
            'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 18, 1.3],
            'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 14, 8, 17, 34, 19, 110],
            'heatmap-opacity': 0.55,
            'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
              0, 'rgba(47,224,155,0)', 0.2, 'rgba(47,224,155,0.45)', 0.45, 'rgba(255,201,61,0.65)', 0.7, 'rgba(255,138,61,0.8)', 1, 'rgba(255,40,90,0.9)'],
          } },
        { id: 'zone-fill', type: 'fill', source: 'zones',
          paint: { 'fill-color': ['coalesce', ['feature-state', 'color'], '#2fe09b'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.34, 0.14] } },
        { id: 'zone-glow', type: 'line', source: 'zones',
          paint: { 'line-color': ['coalesce', ['feature-state', 'color'], '#2fe09b'], 'line-width': 9, 'line-blur': 7, 'line-opacity': 0.28 } },
        { id: 'zone-line', type: 'line', source: 'zones',
          paint: { 'line-color': ['coalesce', ['feature-state', 'color'], '#2fe09b'], 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 1.6] } },
        // Organizer closures: red zone fill, then barrier tape (white base, red dashes) on paths and zone edges.
        { id: 'closure-fill', type: 'fill', source: 'closures', filter: ['==', ['get', 'k'], 'zone'] as unknown as maplibregl.FilterSpecification,
          paint: { 'fill-color': '#ff3b4f', 'fill-opacity': 0.2 } },
        { id: 'closure-shadow', type: 'line', source: 'closures', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#2a0a0e', 'line-width': w(3, 11), 'line-opacity': 0.5, 'line-blur': 2 } },
        { id: 'closure-base', type: 'line', source: 'closures', layout: { 'line-join': 'round' },
          paint: { 'line-color': '#faf7f2', 'line-width': w(2, 7) } },
        { id: 'closure-tape', type: 'line', source: 'closures', layout: { 'line-join': 'round' },
          paint: { 'line-color': '#ff3b4f', 'line-width': w(2, 7), 'line-dasharray': [1.2, 1.2] } },
        { id: 'buildings', type: 'fill-extrusion', source: 'base', filter: kind('building'), minzoom: 14,
          paint: { 'fill-extrusion-color': C.building, 'fill-extrusion-height': ['*', ['coalesce', ['get', 'h'], 7], 1.0],
            'fill-extrusion-opacity': 0.92, 'fill-extrusion-vertical-gradient': true } },
        { id: 'venues', type: 'fill-extrusion', source: 'venues',
          paint: { 'fill-extrusion-color': ['case', ['==', ['get', 'kind'], 'STAGE'], C.stage, C.venue], 'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-opacity': 0.95, 'fill-extrusion-vertical-gradient': true } },
        { id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0b0c0e', 'line-width': w(5, 13, 30), 'line-opacity': 0.9 } },
        { id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': C.route, 'line-width': w(3, 8, 20) } },
        { id: 'route-flow', type: 'line', source: 'route', layout: { 'line-cap': 'butt', 'line-join': 'round' },
          paint: { 'line-color': '#151a02', 'line-width': w(1, 2.6, 6), 'line-opacity': 0.55, 'line-dasharray': DASHES[0] } },
      ],
    } as StyleSpecification;
  }
}

/** Dash patterns stepped in order to make the route appear to flow towards the destination. */
const DASHES: number[][] = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
];

export type { ZoneView };
