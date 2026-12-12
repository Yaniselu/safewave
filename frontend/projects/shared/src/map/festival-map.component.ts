import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, computed, effect, inject, input, output, viewChild,
} from '@angular/core';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, LngLatLike, Map as MlMap, Marker } from 'maplibre-gl';
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';
import { LngLat, MapBundle, Priority, ZoneAttention, ZoneCrowd, ZoneView } from '../api/models';
import { ICONS } from '../ui/icons';
import { VENUE_META } from './venue-meta';

export interface MapPin { id: string; lat: number; lng: number; kind: 'report' | 'help'; priority: Priority; label: string; }

const HEAT_STEP = 0.00012; // degrees of longitude ≈ 10 m at 44°N
const HEAT_RADIUS_Z14 = (HEAT_STEP * 512 * 2 ** 14 / 360) * 2.6; // 2.6 grid spacings, in px at zoom 14
const HEAT_INTENSITY = 0.6; // measured: with this spacing/radius, heatmap-density ≈ zone density / 100
const BASEMAP_URL = 'assets/maps/costinesti-basemap.geojson';

// MapLibre 6 resolves its worker next to its own module, which does not exist after bundling.
// Serve it from our own assets (same origin, so the strict CSP still holds).
maplibregl.setWorkerUrl(new URL('assets/maplibre/maplibre-gl-worker.mjs', document.baseURI).href);

/** Density → colour ramp shared by zone fills, heatmap and legend (green → yellow → red). */
const DENSITY_RAMP: maplibregl.ExpressionSpecification = [
  'interpolate', ['linear'], ['get', 'density'],
  0, '#2fe09b', 45, '#b4e650', 60, '#ffc93d', 75, '#ff8a3d', 90, '#ff4d6d',
];

/**
 * The festival map: a fully offline, stylised basemap (OpenStreetMap-derived GeoJSON) with
 * zones coloured by live crowd density, a heat layer, 3D stages and buildings, and HTML
 * markers for services (no glyph server needed, so it works on a closed festival network).
 */
@Component({
  selector: 'sw-festival-map',
  template: `<div #host class="map-host"></div>`,
  styles: [`
    :host { display: block; position: relative; width: 100%; height: 100%; }
    .map-host { position: absolute; inset: 0; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FestivalMapComponent implements AfterViewInit, OnDestroy {
  readonly bundle = input.required<MapBundle>();
  readonly crowd = input<ZoneCrowd[]>([]);
  readonly attention = input<ZoneAttention[]>([]);
  readonly pins = input<MapPin[]>([]);
  readonly selectedZoneId = input<string | null>(null);
  readonly userLocation = input<{ lat: number; lng: number } | null>(null);
  readonly pickedLocation = input<{ lat: number; lng: number } | null>(null);
  readonly showVenues = input(true);
  readonly showHeat = input(true);
  readonly pitch = input(52);
  readonly interactive = input(true);
  readonly compact = input(false);

  readonly zoneSelected = output<ZoneView>();
  readonly venueSelected = output<string>();
  readonly pinSelected = output<MapPin>();
  readonly mapClicked = output<{ lat: number; lng: number }>();

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly zone = inject(NgZone);
  private map: MlMap | null = null;
  private loaded = false;
  private venueMarkers: Marker[] = [];
  private labelMarkers: Marker[] = [];
  private pinMarkers: Marker[] = [];
  private userMarker: Marker | null = null;
  private pickMarker: Marker | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private readonly densityById = computed(() => {
    const m = new Map<string, number>();
    for (const c of this.crowd().length ? this.crowd() : this.bundle().crowd) m.set(c.zoneId, c.densityPct);
    return m;
  });

  constructor() {
    effect(() => { this.densityById(); this.attention(); this.selectedZoneId(); if (this.loaded) this.updateZones(); });
    effect(() => { const p = this.pins(); if (this.loaded) this.renderPins(p); });
    effect(() => { const u = this.userLocation(); if (this.loaded) this.renderUser(u); });
    effect(() => { const p = this.pickedLocation(); if (this.loaded) this.renderPick(p); });
    effect(() => { const v = this.showVenues(); this.venueMarkers.forEach((m) => (m.getElement().style.display = v ? '' : 'none')); });
    effect(() => { const h = this.showHeat(); if (this.loaded) this.map!.setLayoutProperty('crowd-heat', 'visibility', h ? 'visible' : 'none'); });
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => this.init());
  }

  ngOnDestroy() {
    this.resizeObserver?.disconnect();
    this.map?.remove();
    this.map = null;
  }

  flyToZone(zoneId: string) {
    const z = this.bundle().zones.find((x) => x.id === zoneId);
    if (z && this.map) this.map.flyTo({ center: [z.centerLng, z.centerLat], zoom: 17.4, pitch: this.pitch(), duration: 1200, essential: true });
  }

  flyTo(lat: number, lng: number, zoom = 17.6) {
    this.map?.flyTo({ center: [lng, lat], zoom, duration: 1100, essential: true });
  }

  recenter() {
    const f = this.bundle().festival;
    this.map?.flyTo({ center: [f.centerLng, f.centerLat], zoom: this.fitZoom(f.defaultZoom), bearing: f.bearing, pitch: this.pitch(), duration: 1000 });
  }

  private init() {
    const f = this.bundle().festival;
    const map = new maplibregl.Map({
      container: this.host().nativeElement,
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0a1120' } }],
      },
      center: [f.centerLng, f.centerLat],
      zoom: this.fitZoom(f.defaultZoom) - 1.2,
      bearing: f.bearing - 25,
      pitch: 20,
      maxPitch: 70,
      minZoom: 14,
      maxZoom: 19.5,
      maxBounds: [[f.centerLng - 0.035, f.centerLat - 0.022], [f.centerLng + 0.035, f.centerLat + 0.022]],
      interactive: this.interactive(),
      attributionControl: { compact: true, customAttribution: '© OpenStreetMap contributors · Overture Maps' },
      dragRotate: true,
      pitchWithRotate: true,
    });
    this.map = map;
    if (!this.compact() && this.host().nativeElement.clientWidth >= 600) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'top-right');
    this.resizeObserver = new ResizeObserver(() => map.resize());
    this.resizeObserver.observe(this.host().nativeElement);

    map.on('load', async () => {
      const basemap = await fetch(BASEMAP_URL).then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] }));
      this.addBasemap(map, basemap);
      this.addZones(map);
      this.addVenueFootprints(map);
      this.loaded = true;
      this.updateZones();
      this.renderVenues();
      this.renderZoneLabels();
      this.renderPins(this.pins());
      this.renderUser(this.userLocation());
      this.renderPick(this.pickedLocation());
      if (!this.showHeat()) map.setLayoutProperty('crowd-heat', 'visibility', 'none');
      // Cinematic entrance: swing into the festival's orientation.
      map.easeTo({ zoom: this.fitZoom(f.defaultZoom), bearing: f.bearing, pitch: this.pitch(), duration: 1800, easing: (t: number) => 1 - Math.pow(1 - t, 3) });
    });

    map.on('click', (e) => {
      const hits = map.queryRenderedFeatures(e.point, { layers: ['zones-fill'] });
      this.zone.run(() => {
        this.mapClicked.emit({ lat: e.lngLat.lat, lng: e.lngLat.lng });
        if (hits.length) {
          const z = this.bundle().zones.find((x) => x.id === hits[0].properties?.['id']);
          if (z) this.zoneSelected.emit(z);
        }
      });
    });
    map.on('mouseenter', 'zones-fill', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'zones-fill', () => (map.getCanvas().style.cursor = ''));
  }

  private addBasemap(map: MlMap, data: FeatureCollection) {
    map.addSource('base', { type: 'geojson', data });
    map.addLayer({ id: 'sea', type: 'fill', source: 'base', filter: ['==', ['get', 'kind'], 'sea'], paint: { 'fill-color': '#061a2e' } });
    map.addLayer({ id: 'sea-edge', type: 'line', source: 'base', filter: ['==', ['get', 'kind'], 'sea'], paint: { 'line-color': '#1d6fa3', 'line-width': 1.2, 'line-opacity': 0.55, 'line-blur': 1 } });
    map.addLayer({ id: 'sand', type: 'fill', source: 'base', filter: ['==', ['get', 'kind'], 'sand'], paint: { 'fill-color': '#1d1b17', 'fill-opacity': 0.9 } });
    map.addLayer({ id: 'green', type: 'fill', source: 'base', filter: ['==', ['get', 'kind'], 'green'], paint: { 'fill-color': '#0d2019', 'fill-opacity': 0.9 } });
    map.addLayer({ id: 'site', type: 'fill', source: 'base', filter: ['==', ['get', 'kind'], 'site'], paint: { 'fill-color': '#0f1830', 'fill-opacity': 0.85 } });
    map.addLayer({
      id: 'site-edge', type: 'line', source: 'base', filter: ['==', ['get', 'kind'], 'site'],
      paint: { 'line-color': '#2ee6ff', 'line-width': 1.4, 'line-opacity': 0.5, 'line-dasharray': [3, 2] },
    });
    map.addLayer({
      id: 'roads', type: 'line', source: 'base', filter: ['==', ['get', 'kind'], 'road'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'tier'], 'major', '#2a3a5c', 'minor', '#1f2b45', '#1a243a'],
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 14, ['match', ['get', 'tier'], 'major', 2, 'minor', 1, 0.6], 18, ['match', ['get', 'tier'], 'major', 14, 'minor', 8, 3]],
      },
    });
    map.addLayer({
      id: 'buildings', type: 'fill-extrusion', source: 'base', filter: ['==', ['get', 'kind'], 'building'],
      paint: {
        'fill-extrusion-color': '#16213a',
        'fill-extrusion-height': ['coalesce', ['get', 'h'], 6],
        'fill-extrusion-opacity': 0.88,
        'fill-extrusion-vertical-gradient': true,
      },
    });
  }

  private addZones(map: MlMap) {
    map.addSource('zones', { type: 'geojson', data: this.zoneCollection() });
    map.addSource('heat', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'crowd-heat', type: 'heatmap', source: 'heat',
      paint: {
        // Points sit on a fixed ~10 m grid and the radius doubles per zoom level like the grid spacing does,
        // so the overlap is constant: heatmap-density ≈ zone density / 100 at every zoom. The colour ramp
        // below therefore matches the zone colours and the legend, and fades smoothly between zones.
        'heatmap-weight': ['interpolate', ['linear'], ['get', 'density'], 0, 0, 100, 1],
        'heatmap-intensity': HEAT_INTENSITY,
        'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 14, HEAT_RADIUS_Z14, 20, HEAT_RADIUS_Z14 * 64],
        'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.85, 18, 0.7],
        'heatmap-color': [
          'interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(47,224,155,0)', 0.06, 'rgba(47,224,155,0.28)', 0.25, 'rgba(47,224,155,0.55)', 0.45, 'rgba(190,232,80,0.62)',
          0.6, 'rgba(255,201,61,0.7)', 0.75, 'rgba(255,138,61,0.78)', 0.9, 'rgba(255,77,109,0.86)', 1, 'rgba(255,40,90,0.92)',
        ],
      },
    });
    map.addLayer({
      id: 'zones-fill', type: 'fill', source: 'zones',
      paint: { 'fill-color': DENSITY_RAMP, 'fill-opacity': ['case', ['get', 'selected'], 0.38, 0.2] },
    });
    map.addLayer({
      id: 'zones-glow', type: 'line', source: 'zones',
      paint: { 'line-color': DENSITY_RAMP, 'line-width': ['case', ['get', 'selected'], 9, 5], 'line-blur': 6, 'line-opacity': 0.55 },
    });
    map.addLayer({
      id: 'zones-line', type: 'line', source: 'zones',
      paint: { 'line-color': DENSITY_RAMP, 'line-width': ['case', ['get', 'selected'], 2.6, 1.4], 'line-opacity': 0.95 },
    });
    map.addLayer({
      id: 'zones-flag', type: 'line', source: 'zones', filter: ['==', ['get', 'flagged'], true],
      paint: { 'line-color': '#ffffff', 'line-width': 1.2, 'line-dasharray': [1, 2], 'line-opacity': 0.9 },
    });
    let phase = 0;
    // Gentle "breathing" on flagged zones so attention items are visible without being noisy.
    const tick = () => {
      if (!this.map) return;
      phase = (phase + 0.04) % (Math.PI * 2);
      if (this.map.getLayer('zones-flag')) this.map.setPaintProperty('zones-flag', 'line-opacity', 0.45 + 0.45 * Math.sin(phase));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private addVenueFootprints(map: MlMap) {
    const features: Feature<Polygon>[] = this.bundle().venues.filter((v) => v.footprint?.length).map((v) => ({
      type: 'Feature', properties: { kind: v.kind, h: Math.max(v.heightM, 3) }, geometry: { type: 'Polygon', coordinates: [v.footprint as LngLat[]] },
    }));
    map.addSource('venues-3d', { type: 'geojson', data: { type: 'FeatureCollection', features } });
    map.addLayer({
      id: 'venues-3d', type: 'fill-extrusion', source: 'venues-3d',
      paint: {
        'fill-extrusion-color': ['match', ['get', 'kind'], 'STAGE', '#5b3fd6', 'MEDICAL', '#b8344f', '#24406e'],
        'fill-extrusion-height': ['get', 'h'],
        'fill-extrusion-opacity': 0.95,
      },
    });
  }

  private zoneCollection(): FeatureCollection<Polygon> {
    const d = this.densityById();
    const flagged = new Set(this.attention().filter((a) => a.flagged).map((a) => a.zoneId));
    const sel = this.selectedZoneId();
    return {
      type: 'FeatureCollection',
      features: this.bundle().zones.map((z) => ({
        type: 'Feature',
        properties: { id: z.id, name: z.name, density: d.get(z.id) ?? 0, flagged: flagged.has(z.id), selected: z.id === sel },
        geometry: { type: 'Polygon', coordinates: [closeRing(z.polygon)] },
      })),
    };
  }

  /** The festival's default zoom is tuned for a ~1000 px wide map; zoom out on narrower screens. */
  private fitZoom(base: number): number {
    const w = this.host().nativeElement.clientWidth || 1000;
    return base + Math.log2(Math.min(1, Math.max(w, 320) / 1000)) * 0.5 + (this.compact() ? -0.3 : 0);
  }

  /** Samples points on a grid inside each zone; their weight is the zone density. */
  private heatCollection(): FeatureCollection<Point> {
    const d = this.densityById();
    const features: Feature<Point>[] = [];
    for (const z of this.bundle().zones) {
      const density = d.get(z.id) ?? 0;
      const ring = z.polygon;
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const step = HEAT_STEP;
      const stepY = HEAT_STEP * 0.72; // ≈ same metres as step at this latitude
      for (let x = minX + step / 2; x < maxX; x += step) {
        for (let y = minY + stepY / 2; y < maxY; y += stepY) {
          if (inside(ring, x, y)) features.push({ type: 'Feature', properties: { density }, geometry: { type: 'Point', coordinates: [x, y] } });
        }
      }
    }
    return { type: 'FeatureCollection', features };
  }

  private updateZones() {
    if (!this.map) return;
    (this.map.getSource('zones') as GeoJSONSource | undefined)?.setData(this.zoneCollection());
    (this.map.getSource('heat') as GeoJSONSource | undefined)?.setData(this.heatCollection());
    this.updateZoneLabels();
  }

  private renderVenues() {
    this.venueMarkers.forEach((m) => m.remove());
    this.venueMarkers = this.bundle().venues.map((v) => {
      const meta = VENUE_META[v.kind];
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `sw-venue sw-venue-${v.kind.toLowerCase()}`;
      el.title = v.name;
      el.setAttribute('aria-label', v.name);
      el.style.setProperty('--c', meta.color);
      el.appendChild(svgIcon(meta.icon, v.kind === 'STAGE' ? 16 : 13));
      if (v.kind === 'STAGE' || v.kind === 'MEDICAL') {
        const tag = document.createElement('span');
        tag.className = 'sw-venue-tag';
        tag.textContent = v.name;
        el.appendChild(tag);
      }
      el.addEventListener('click', (e) => { e.stopPropagation(); this.zone.run(() => this.venueSelected.emit(v.id)); });
      if (!this.showVenues()) el.style.display = 'none';
      return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([v.lng, v.lat]).addTo(this.map!);
    });
  }

  private renderZoneLabels() {
    this.labelMarkers.forEach((m) => m.remove());
    this.labelMarkers = this.bundle().zones.map((z) => {
      const el = document.createElement('div');
      el.className = 'sw-zone-label';
      el.dataset['zone'] = z.id;
      el.innerHTML = '<span class="n"></span><span class="p"></span>';
      (el.querySelector('.n') as HTMLElement).textContent = z.name.split(' · ')[0];
      return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([z.centerLng, z.centerLat]).addTo(this.map!);
    });
    this.updateZoneLabels();
  }

  private updateZoneLabels() {
    const d = this.densityById();
    const active = new Map(this.attention().map((a) => [a.zoneId, a]));
    for (const m of this.labelMarkers) {
      const el = m.getElement();
      const id = el.dataset['zone']!;
      const pct = d.get(id) ?? 0;
      (el.querySelector('.p') as HTMLElement).textContent = `${pct}%`;
      el.classList.toggle('hot', pct >= 70);
      el.classList.toggle('flagged', !!active.get(id)?.flagged);
      el.classList.toggle('sel', id === this.selectedZoneId());
    }
  }

  private renderPins(pins: MapPin[]) {
    this.pinMarkers.forEach((m) => m.remove());
    this.pinMarkers = pins.map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `sw-pin sw-pin-${p.kind} sw-pin-${p.priority.toLowerCase()}`;
      el.title = p.label;
      el.setAttribute('aria-label', p.label);
      el.appendChild(svgIcon(p.kind === 'help' ? 'hand-heart' : 'triangle-alert', 13));
      el.addEventListener('click', (e) => { e.stopPropagation(); this.zone.run(() => this.pinSelected.emit(p)); });
      return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(this.map!);
    });
  }

  private renderUser(u: { lat: number; lng: number } | null) {
    this.userMarker?.remove();
    this.userMarker = null;
    if (!u || !this.map) return;
    const el = document.createElement('div');
    el.className = 'sw-me';
    this.userMarker = new maplibregl.Marker({ element: el }).setLngLat([u.lng, u.lat]).addTo(this.map);
  }

  private renderPick(p: { lat: number; lng: number } | null) {
    this.pickMarker?.remove();
    this.pickMarker = null;
    if (!p || !this.map) return;
    const el = document.createElement('div');
    el.className = 'sw-pick';
    el.appendChild(svgIcon('map-pin', 26));
    this.pickMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat] as LngLatLike).addTo(this.map);
  }
}

function closeRing(r: LngLat[]): LngLat[] {
  if (!r.length) return r;
  const [a, b] = [r[0], r[r.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? r : [...r, a];
}

function inside(ring: LngLat[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function svgIcon(name: string, size: number): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const [tag, attrs] of ICONS[name] ?? []) {
    const c = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, String(v));
    svg.appendChild(c);
  }
  return svg;
}
