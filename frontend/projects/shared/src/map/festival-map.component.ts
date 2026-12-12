import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, computed, effect, inject, input, output, signal, viewChild,
} from '@angular/core';
import { ClosureView, LngLat, MapBundle, Priority, ZoneAttention, ZoneCrowd, ZoneView } from '../api/models';
import { IconComponent } from '../ui/icon.component';
import { ICONS } from '../ui/icons';
import { Basemap, FestivalScene } from './real-map-scene';
import { VENUE_META } from './venue-meta';

export interface MapPin { id: string; lat: number; lng: number; kind: 'report' | 'help'; priority: Priority; label: string; }
/** A friend (or meeting point) shown live on the map. */
export interface MapPerson {
  id: string; name: string; lat: number; lng: number; accuracy: number | null; heading: number | null;
  color: string; simulated: boolean; stale: boolean; kind?: 'friend' | 'meetup';
}
/** Where the user is: a blue dot with a heading cone and an accuracy ring. */
export interface MapUser { lat: number; lng: number; heading?: number | null; accuracy?: number | null; simulated?: boolean; }

const BASEMAP_URL = 'assets/maps/costinesti-basemap.geojson';
let basemap: Promise<Basemap> | null = null;
const loadBasemap = () => (basemap ??= fetch(new URL(BASEMAP_URL, document.baseURI)).then((r) => r.json()).catch(() => { basemap = null; return { features: [] }; }));
const SITE_URL = 'assets/maps/costinesti-site.geojson';
let site: Promise<{ features: unknown[] }> | null = null;
/** The detailed site plan (loaded once, shared by every map on the page). */
export const loadSite = () => (site ??= fetch(new URL(SITE_URL, document.baseURI))
  .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
  .catch(() => { site = null; return { features: [] }; }));

interface Marker {
  wrap: HTMLDivElement; el: HTMLElement; lng: number; lat: number; h: number; minor?: boolean;
  /** Higher wins when two markers overlap on screen; Infinity never hides. */
  prio: number; anchor: 'center' | 'bottom' | 'label'; w?: number; hh?: number; below?: number; id?: string;
  /** GPS accuracy in metres: drawn as a ring scaled to the map. */
  acc?: number;
  /** Compass heading in degrees, turned to match the camera on every layout. */
  hd?: number;
}

/**
 * The festival map: a real 1:1 map on MapLibre GL (see FestivalScene in real-map-scene.ts) with
 * 3D buildings and stages, live crowd zones and a heat layer. HTML markers for services, labels
 * and pins float above it, so they stay crisp and accessible (buttons with labels).
 */
@Component({
  selector: 'sw-festival-map',
  imports: [IconComponent],
  template: `
    <div #host class="map-host"></div>
    <div #overlay class="overlay"></div>
    @if (nav()) {
      <div class="nav">
        <button type="button" (click)="zoom(0.7)" aria-label="Zoom in"><sw-icon name="plus" [size]="17" /></button>
        <button type="button" (click)="zoom(1.42)" aria-label="Zoom out"><sw-icon name="minus" [size]="17" /></button>
        <button type="button" (click)="tilt()" aria-label="Switch between 2D and 3D"><sw-icon name="box" [size]="17" /></button>
      </div>
    }
    @if (failed()) {
      <div class="fallback" role="status">
        <strong>3D map unavailable</strong>
        <span>Your browser has WebGL turned off. The zone list and alerts still work.</span>
      </div>
    }
    <div class="attrib">© OpenStreetMap contributors</div>
  `,
  styles: [`
    :host { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; background: #16181d; isolation: isolate; }
    .map-host { position: absolute; inset: 0; }
    .map-host :is(canvas) { width: 100%; height: 100%; }
    .overlay { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
    :host ::ng-deep .mk { position: absolute; left: 0; top: 0; will-change: transform; }
    :host ::ng-deep .mk > .a { transform: translate(-50%, -50%); pointer-events: auto; }
    :host ::ng-deep .mk.bottom > .a { transform: translate(-50%, -100%); }
    :host ::ng-deep .mk.label > .a { pointer-events: none; }
    :host ::ng-deep .mk { transition: opacity .25s ease, visibility .25s; }
    :host ::ng-deep .mk.off { opacity: 0; visibility: hidden; }
    .nav { position: absolute; top: 12px; right: 12px; display: grid; gap: 6px; z-index: 2; }
    .nav button {
      width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%; cursor: pointer; color: #f3f4ef;
      background: rgba(20, 21, 23, 0.62); border: 1px solid rgba(255, 255, 255, 0.16); backdrop-filter: blur(14px);
      transition: transform 0.18s ease, background 0.18s ease;
    }
    .nav button:hover { background: rgba(20, 21, 23, 0.82); transform: scale(1.06); }
    .nav button:active { transform: scale(0.94); }
    .attrib { position: absolute; right: 8px; bottom: var(--sw-map-attrib-bottom, 6px); font: 500 10px/1 var(--sw-font, system-ui); color: rgba(243, 244, 239, 0.7);
      background: rgba(12, 12, 16, 0.55); padding: 3px 6px; border-radius: 999px; pointer-events: none; z-index: 2; }
    .fallback { position: absolute; inset: 0; display: grid; place-content: center; gap: 6px; text-align: center; padding: 24px;
      background: #151618; color: #f3f4ef; font: 500 13px/1.4 var(--sw-font, system-ui); }
    .fallback span { color: rgba(243, 244, 239, 0.6); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FestivalMapComponent implements AfterViewInit, OnDestroy {
  readonly bundle = input.required<MapBundle>();
  readonly crowd = input<ZoneCrowd[]>([]);
  readonly attention = input<ZoneAttention[]>([]);
  readonly pins = input<MapPin[]>([]);
  readonly selectedZoneId = input<string | null>(null);
  readonly userLocation = input<MapUser | null>(null);
  readonly people = input<MapPerson[]>([]);
  readonly closures = input<ClosureView[]>([]);
  readonly pickedLocation = input<{ lat: number; lng: number } | null>(null);
  /** A walking route to draw ([lng, lat] points), or null. The camera frames it when it changes. */
  readonly route = input<LngLat[] | null>(null);
  readonly showVenues = input(true);
  readonly showHeat = input(true);
  readonly pitch = input(52);
  readonly interactive = input(true);
  readonly compact = input(false);

  readonly zoneSelected = output<ZoneView>();
  readonly venueSelected = output<string>();
  readonly pinSelected = output<MapPin>();
  readonly personSelected = output<string>();
  readonly mapClicked = output<{ lat: number; lng: number }>();

  readonly failed = signal(false);
  readonly nav = signal(false);

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly overlay = viewChild.required<ElementRef<HTMLDivElement>>('overlay');
  private readonly zone = inject(NgZone);
  private scene: FestivalScene | null = null;
  private venues: (Marker & { id: string })[] = [];
  private labels: (Marker & { id: string })[] = [];
  private pinMarkers: Marker[] = [];
  private user: Marker | null = null;
  private personMarkers = new Map<string, Marker & { person: MapPerson }>();
  private pick: Marker | null = null;
  private layoutQueued = false;

  private readonly densityById = computed(() => {
    const m = new Map<string, number>();
    for (const c of this.crowd().length ? this.crowd() : this.bundle().crowd) m.set(c.zoneId, c.densityPct);
    return m;
  });

  constructor() {
    effect(() => { this.densityById(); this.attention(); this.selectedZoneId(); this.zone.runOutsideAngular(() => this.updateCrowd()); });
    effect(() => { const p = this.pins(); this.zone.runOutsideAngular(() => this.renderPins(p)); });
    effect(() => { const u = this.userLocation(); this.zone.runOutsideAngular(() => this.renderUser(u)); });
    effect(() => { const p = this.people(); this.zone.runOutsideAngular(() => this.renderPeople(p)); });
    effect(() => { const c = this.closures(); this.zone.runOutsideAngular(() => this.drawClosures(c)); });
    effect(() => { const p = this.pickedLocation(); this.zone.runOutsideAngular(() => (this.pick = this.single(this.pick, p, 'sw-pick', 'map-pin', true))); });
    effect(() => { const v = this.showVenues(); this.venues.forEach((m) => (m.wrap.style.display = v ? '' : 'none')); });
    effect(() => { const h = this.showHeat(); this.scene?.setHeatVisible(h); });
    effect(() => { const r = this.route(); this.zone.runOutsideAngular(() => this.drawRoute(r, true)); });
  }

  private routeKey = '';
  private drawRoute(r: LngLat[] | null, frame: boolean) {
    if (!this.scene) return;
    this.scene.setRoute(r);
    // Re-frame only when the destination changes, not on every live re-route while walking.
    const key = r?.length ? r[r.length - 1].join(',') : '';
    if (frame && r && key !== this.routeKey) this.scene.flyToRoute(r);
    this.routeKey = key;
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => this.init());
  }

  ngOnDestroy() {
    this.scene?.dispose();
    this.scene = null;
  }

  flyToZone(zoneId: string) { this.scene?.flyToZone(zoneId); }
  flyTo(lat: number, lng: number, zoom = 17.6) { this.scene?.flyTo(lat, lng, zoom); }
  /** Live navigation: keep the camera behind the walker. */
  follow(lat: number, lng: number, heading: number | null, ms = 850) { this.scene?.follow(lat, lng, heading, 150, ms); }
  recenter() { this.scene?.recenter(); }
  zoom(f: number) { this.scene?.zoomBy(f); }
  tilt() { this.scene?.toggleTilt(); }

  private init() {
    const el = this.host().nativeElement;
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      this.scene = new FestivalScene(el, this.bundle(), { interactive: this.interactive(), compact: this.compact(), pitch: this.pitch(), reducedMotion }, {
        click: (lat, lng, zoneId) => this.zone.run(() => {
          this.mapClicked.emit({ lat, lng });
          const z = zoneId ? this.bundle().zones.find((x) => x.id === zoneId) : null;
          if (z) this.zoneSelected.emit(z);
        }),
        viewChanged: () => this.queueLayout(),
      });
    } catch {
      this.zone.run(() => this.failed.set(true));
      return;
    }
    this.zone.run(() => this.nav.set(this.interactive() && !this.compact() && el.clientWidth >= 600));
    this.renderVenues();
    this.renderZoneLabels();
    this.updateCrowd();
    this.renderPins(this.pins());
    this.renderUser(this.userLocation());
    this.renderPeople(this.people());
    this.drawClosures(this.closures());
    this.pick = this.single(null, this.pickedLocation(), 'sw-pick', 'map-pin', true);
    this.scene.setHeatVisible(this.showHeat());
    this.drawRoute(this.route(), true);
    loadBasemap().then((b) => this.scene?.setBasemap(b));
    loadSite().then((x) => this.scene?.setSite(x));
  }

  private updateCrowd() {
    if (!this.scene) return;
    const flagged = new Set(this.attention().filter((a) => a.flagged).map((a) => a.zoneId));
    this.scene.setCrowd(this.densityById(), flagged, this.selectedZoneId());
    const d = this.densityById();
    for (const m of this.labels) {
      const pct = d.get(m.id) ?? 0;
      (m.el.querySelector('.p') as HTMLElement).textContent = `${pct}%`;
      m.el.classList.toggle('hot', pct >= 70);
      m.el.classList.toggle('flagged', flagged.has(m.id));
      m.el.classList.toggle('sel', m.id === this.selectedZoneId());
      m.w = undefined; // text changed: measure again on next layout
    }
    this.queueLayout();
  }

  // ───────────────────────────────────────────── HTML overlays

  private queueLayout() {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    queueMicrotask(() => { this.layoutQueued = false; this.layout(); });
  }

  private layout() {
    const s = this.scene;
    if (!s) return;
    const all: Marker[] = [...this.labels, ...this.venues, ...this.pinMarkers, ...this.personMarkers.values()];
    if (this.user) all.push(this.user);
    if (this.pick) all.push(this.pick);
    // Zoomed out, only stages and medical points keep their markers (less clutter).
    const far = s.distance() > 520;
    const sel = this.selectedZoneId();
    const shown: { m: Marker; x: number; y: number; prio: number }[] = [];
    let north: number | null = null;
    for (const m of all) {
      const p = s.toScreen(m.lng, m.lat, m.h);
      const hidden = !p.visible || (far && !!m.minor) || m.wrap.style.display === 'none';
      if (hidden) { m.wrap.classList.add('off'); continue; }
      m.wrap.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
      if (m.acc) {
        // Accuracy ring: project a point `acc` metres north to get its size on screen.
        const q = s.toScreen(m.lng, m.lat + m.acc / 111_320, m.h);
        const r = Math.min(160, Math.max(10, Math.hypot(q.x - p.x, q.y - p.y)));
        m.wrap.style.setProperty('--acc', `${(r * 2).toFixed(0)}px`);
      }
      if (m.hd != null) {
        north ??= this.mapNorth();
        m.wrap.style.setProperty('--hd', `${(m.hd + north).toFixed(0)}deg`);
      }
      m.wrap.style.zIndex = String(Math.max(1, 100000 - Math.round(p.depth)));
      shown.push({ m, x: p.x, y: p.y, prio: m.id && m.id === sel ? 95 : m.prio });
    }
    // Declutter: keep the most important marker where two would overlap on screen.
    shown.sort((a, b) => b.prio - a.prio);
    const placed: [number, number, number, number][] = [];
    for (const it of shown) {
      const m = it.m;
      if (!m.w) {
        // Venue names hang below their icon: include that tag in the footprint.
        const tag = m.el.querySelector<HTMLElement>('.sw-venue-tag');
        m.w = Math.max(m.el.offsetWidth, tag?.offsetWidth ?? 0); m.hh = m.el.offsetHeight; m.below = tag ? 5 + tag.offsetHeight : 0;
      }
      const w = m.w + 4, h = (m.hh ?? 0) + 4;
      const x0 = it.x - w / 2, y0 = m.anchor === 'bottom' ? it.y - h : it.y - h / 2;
      const box: [number, number, number, number] = [x0, y0, x0 + w, y0 + h + (m.below ?? 0)];
      const hit = it.prio !== Infinity && placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      m.wrap.classList.toggle('off', hit);
      if (!hit) placed.push(box);
    }
  }

  private marker(el: HTMLElement, lng: number, lat: number, h: number, kind: 'center' | 'bottom' | 'label'): Marker {
    const wrap = document.createElement('div');
    wrap.className = `mk ${kind}`;
    const a = document.createElement('div');
    a.className = 'a';
    a.appendChild(el);
    wrap.appendChild(a);
    this.overlay().nativeElement.appendChild(wrap);
    return { wrap, el, lng, lat, h, anchor: kind, prio: 50 };
  }

  private renderVenues() {
    const show = this.showVenues();
    this.venues = this.bundle().venues.map((v) => {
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
      const prio = v.kind === 'STAGE' ? 80 : v.kind === 'MEDICAL' ? 75 : v.kind === 'ENTRANCE' ? 55 : 30;
      const m = { ...this.marker(el, v.lng, v.lat, this.scene!.venueTop(v.id), 'center'), id: v.id, prio, minor: prio === 30 };
      if (!show) m.wrap.style.display = 'none';
      return m;
    });
  }

  private renderZoneLabels() {
    this.labels = this.bundle().zones.map((z) => {
      const el = document.createElement('div');
      el.className = 'sw-zone-label';
      el.innerHTML = '<span class="n"></span><span class="p"></span>';
      (el.querySelector('.n') as HTMLElement).textContent = z.name.split(' · ')[0];
      return { ...this.marker(el, z.centerLng, z.centerLat, 2, 'label'), id: z.id, prio: 60 };
    });
  }

  private renderPins(pins: MapPin[]) {
    if (!this.scene) return;
    this.pinMarkers.forEach((m) => m.wrap.remove());
    this.pinMarkers = pins.map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `sw-pin sw-pin-${p.kind} sw-pin-${p.priority.toLowerCase()}`;
      el.title = p.label;
      el.setAttribute('aria-label', p.label);
      el.appendChild(svgIcon(p.kind === 'help' ? 'hand-heart' : 'triangle-alert', 13));
      el.addEventListener('click', (e) => { e.stopPropagation(); this.zone.run(() => this.pinSelected.emit(p)); });
      return { ...this.marker(el, p.lng, p.lat, 0, 'bottom'), prio: Infinity };
    });
    this.queueLayout();
  }

  private renderUser(u: MapUser | null) {
    if (!this.scene) return;
    if (!u) { this.user?.wrap.remove(); this.user = null; return; }
    if (!this.user) {
      const el = document.createElement('div');
      el.className = 'sw-me';
      el.innerHTML = '<span class="acc"></span><span class="cone"></span><span class="dot"></span>';
      this.user = { ...this.marker(el, u.lng, u.lat, 0, 'center'), prio: Infinity };
    }
    this.user.lng = u.lng;
    this.user.lat = u.lat;
    this.user.acc = u.accuracy ?? undefined;
    this.user.hd = u.heading ?? undefined;
    this.user.el.classList.toggle('heading', u.heading != null);
    this.user.el.classList.toggle('sim', !!u.simulated);
    this.queueLayout();
  }

  /** Where north points on screen (degrees clockwise from up), given the current camera turn. */
  private mapNorth(): number {
    const s = this.scene!;
    const f = this.bundle().festival;
    const here = s.toScreen(f.centerLng, f.centerLat, 0);
    const up = s.toScreen(f.centerLng, f.centerLat + 0.0005, 0);
    return (Math.atan2(up.x - here.x, here.y - up.y) * 180) / Math.PI;
  }

  private renderPeople(people: MapPerson[]) {
    if (!this.scene) return;
    const seen = new Set<string>();
    for (const p of people) {
      seen.add(p.id);
      let m = this.personMarkers.get(p.id);
      if (!m) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `sw-friend ${p.kind === 'meetup' ? 'meetup' : ''}`;
        el.innerHTML = '<span class="acc"></span><span class="hd"></span><span class="bub"></span><span class="nm"></span>';
        el.addEventListener('click', (e) => { e.stopPropagation(); this.zone.run(() => this.personSelected.emit(p.id)); });
        m = { ...this.marker(el, p.lng, p.lat, 0, 'center'), prio: Infinity, person: p };
        this.personMarkers.set(p.id, m);
      }
      m.person = p;
      m.lng = p.lng;
      m.lat = p.lat;
      m.acc = p.kind === 'meetup' ? undefined : p.accuracy ?? undefined;
      const el = m.el;
      el.style.setProperty('--c', p.color);
      el.classList.toggle('stale', p.stale);
      el.classList.toggle('sim', p.simulated);
      el.classList.toggle('heading', p.heading != null && !p.stale);
      m.hd = p.heading ?? undefined;
      (el.querySelector('.bub') as HTMLElement).textContent = p.kind === 'meetup' ? '★' : initials(p.name);
      (el.querySelector('.nm') as HTMLElement).textContent = p.name;
      el.setAttribute('aria-label', p.kind === 'meetup' ? `Meeting point: ${p.name}` : `${p.name}${p.simulated ? ' (simulated position)' : ''}`);
      m.w = undefined;
    }
    for (const [id, m] of this.personMarkers) if (!seen.has(id)) { m.wrap.remove(); this.personMarkers.delete(id); }
    this.queueLayout();
  }

  private drawClosures(list: ClosureView[]) {
    if (!this.scene) return;
    const rings = list.filter((c) => c.zoneId).map((c) => this.bundle().zones.find((z) => z.id === c.zoneId)?.polygon)
      .filter((r): r is LngLat[] => !!r);
    const paths = list.filter((c) => c.path?.length).map((c) => c.path as LngLat[]);
    this.scene.setClosures(paths, rings);
  }

  private single(prev: Marker | null, at: { lat: number; lng: number } | null, cls: string, icon: string | null, bottom: boolean): Marker | null {
    prev?.wrap.remove();
    if (!at || !this.scene) return null;
    const el = document.createElement('div');
    el.className = cls;
    if (icon) el.appendChild(svgIcon(icon, 26));
    const m: Marker = { ...this.marker(el, at.lng, at.lat, 0, bottom ? 'bottom' : 'center'), prio: Infinity };
    m.wrap.querySelector('.a')!.setAttribute('style', 'pointer-events:none');
    this.queueLayout();
    return m;
  }
}

function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\s-]/gu, ' ').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

function svgIcon(name: string, size: number): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('width', String(size));
  el.setAttribute('height', String(size));
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('fill', 'none');
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', '2');
  el.setAttribute('stroke-linecap', 'round');
  el.setAttribute('stroke-linejoin', 'round');
  for (const [tag, attrs] of ICONS[name] ?? []) {
    const c = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, String(v));
    el.appendChild(c);
  }
  return el;
}
