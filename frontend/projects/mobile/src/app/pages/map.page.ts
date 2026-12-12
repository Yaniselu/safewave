import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  CrowdLegendComponent, IconComponent, LEVEL_LABEL, NumberTickerComponent, VENUE_META, VenueKind, VenueView, ZoneView,
  compact, densityColor,
} from '@sw/shared';
import { FestivalMapComponent, MapPin, RouteResult, WalkRouter, loadWalkGraph } from '@sw/shared/map';
import { RewardsStore } from '../rewards/rewards.store';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';

/** Something you can walk to: a zone (stage, food corner…) or a place (toilets, water…). */
export interface Destination { kind: 'ZONE' | 'VENUE'; id: string; name: string; sub: string; lat: number; lng: number; icon: string; color: string; group: string; }

/** Quick destinations: tap one and the app routes you to the nearest (by walking time). */
const QUICK: { key: string; label: string; icon: string; venues: VenueKind[]; zones?: string[] }[] = [
  { key: 'FOOD', label: 'Food', icon: 'utensils', venues: ['FOOD'], zones: ['FOOD'] },
  { key: 'TOILET', label: 'Toilets', icon: 'toilet', venues: ['TOILET'] },
  { key: 'WATER', label: 'Water', icon: 'droplets', venues: ['WATER'] },
  { key: 'MEDICAL', label: 'Medical', icon: 'heart-pulse', venues: ['MEDICAL'] },
  { key: 'BAR', label: 'Bars', icon: 'beer', venues: ['BAR'] },
  { key: 'INFO', label: 'Help desk', icon: 'info', venues: ['INFO'] },
  { key: 'EXIT', label: 'Exit', icon: 'door-open', venues: ['ENTRANCE'] },
];

const GROUP_ORDER = ['Stages', 'Food & drink', 'Essentials', 'Help & safety', 'Areas', 'Gates'];

@Component({
  selector: 'sw-map',
  imports: [FestivalMapComponent, IconComponent, CrowdLegendComponent, NumberTickerComponent],
  templateUrl: './map.page.html',
  styleUrl: './map.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapPage {
  readonly store = inject(FestivalStore);
  readonly location = inject(LocationService);
  private readonly router = inject(Router);
  private readonly rewards = inject(RewardsStore);
  private readonly map = viewChild(FestivalMapComponent);
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('q');

  readonly selectedZone = signal<ZoneView | null>(null);
  readonly selectedVenue = signal<VenueView | null>(null);
  readonly expanded = signal(false);
  readonly showHeat = signal(true);
  readonly showVenues = signal(true);
  readonly locating = signal(false);
  readonly meta = VENUE_META;
  readonly levelLabel = LEVEL_LABEL;
  readonly color = densityColor;
  readonly compact = compact;
  readonly quick = QUICK;

  // ───────────── navigation state
  readonly walk = signal<WalkRouter | null>(null);
  readonly walkError = signal(false);
  readonly picking = signal(false);
  readonly query = signal('');
  readonly dest = signal<Destination | null>(null);
  /** 'me' = device (or demo) location; otherwise the id of a gate venue to start from. */
  readonly start = signal<string>('me');
  readonly avoidCrowds = signal(true);
  readonly choosingStart = signal(false);

  /** A place another screen asked us to show (e.g. a staff task): /map?lat=..&lng=..&label=.. */
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  readonly target = computed<MapPin[]>(() => {
    const q = this.params();
    const lat = Number(q?.get('lat')), lng = Number(q?.get('lng'));
    if (!q?.get('lat') || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [{ id: 'target', lat, lng, kind: 'help', priority: 'HIGH', label: q.get('label') ?? 'Task location' }];
  });

  constructor() {
    // Daily missions: checking the crowd map and planning a route (small, once a day).
    this.rewards.load().then(() => this.rewards.report('VIEW_MAP'));
    effect(() => { if (this.route()) untracked(() => this.rewards.report('PLAN_ROUTE')); });
    // The walkway network is a small static file; build the router once the map data is here.
    effect(() => {
      const b = this.store.bundle();
      if (!b || untracked(this.walk)) return;
      loadWalkGraph()
        .then((g) => this.walk.set(new WalkRouter(g, b.zones, { lat: b.festival.centerLat, lng: b.festival.centerLng })))
        .catch(() => this.walkError.set(true));
    });
    // Deep links: ?lat&lng (a task), ?zone=<id>, ?to=<zone or venue id> (route there),
    // ?go=FOOD|TOILET|WATER|MEDICAL|BAR|INFO|EXIT (route to the nearest), ?find=… (same as go), ?nav=1 (open search).
    effect(() => {
      const q = this.params();
      const m = this.map();
      const zones = this.store.zones();
      const walk = this.walk();
      if (!q || !m || !zones.length) return;
      const t = this.target()[0];
      const zone = q.get('zone');
      const to = q.get('to');
      const go = q.get('go') ?? q.get('find');
      const nav = q.get('nav');
      untracked(() => setTimeout(() => {
        if (t) m.flyTo(t.lat, t.lng, 18.2);
        else if (to) { const d = this.destinations().find((x) => x.id === to); if (d) this.navigateTo(d); }
        else if (go && walk) this.goNearest(go);
        else if (zone) { const z = zones.find((x) => x.id === zone); if (z) this.selectZone(z); }
        else if (nav) this.openSearch();
      }, 450));
    });
  }

  readonly zoneCrowd = computed(() => {
    const z = this.selectedZone();
    return z ? this.store.crowdByZone().get(z.id) ?? null : null;
  });
  readonly zoneVenues = computed(() => {
    const z = this.selectedZone();
    return z ? (this.store.bundle()?.venues ?? []).filter((v) => v.zoneId === z.id) : [];
  });
  readonly alternatives = computed(() => {
    const z = this.selectedZone();
    const c = this.zoneCrowd();
    if (!z || !c || c.densityPct < 70) return [];
    return this.store.ranked().filter((x) => x.zone.id !== z.id && x.zone.kind === z.kind || (z.kind === 'STAGE' && ['CHILL', 'BEACH', 'FOOD'].includes(x.zone.kind)))
      .filter((x) => x.crowd!.densityPct < 60).slice(-2).reverse();
  });
  readonly ringDash = computed(() => {
    const pct = this.zoneCrowd()?.densityPct ?? 0;
    const c = 2 * Math.PI * 34;
    return `${(pct / 100) * c} ${c}`;
  });

  // ───────────── destinations & routing

  readonly destinations = computed<Destination[]>(() => {
    const b = this.store.bundle();
    if (!b) return [];
    const zoneName = new Map(b.zones.map((z) => [z.id, z.name.split(' · ')[0]]));
    const zoneIcon: Record<string, string> = { STAGE: 'music', FOOD: 'utensils', CHILL: 'umbrella', BEACH: 'waves', ENTRANCE: 'log-in', CAMPING: 'tent', SERVICE: 'shield-plus' };
    const zoneGroup: Record<string, string> = { STAGE: 'Stages', FOOD: 'Food & drink', ENTRANCE: 'Gates' };
    const venueGroup: Partial<Record<VenueKind, string>> = {
      FOOD: 'Food & drink', BAR: 'Food & drink', TOILET: 'Essentials', WATER: 'Essentials', CHARGING: 'Essentials', LOCKER: 'Essentials',
      MEDICAL: 'Help & safety', INFO: 'Help & safety', SECURITY: 'Help & safety', ENTRANCE: 'Gates',
    };
    const zones: Destination[] = b.zones.map((z) => ({
      kind: 'ZONE', id: z.id, name: z.name, sub: z.description.split('.')[0], lat: z.centerLat, lng: z.centerLng,
      icon: zoneIcon[z.kind] ?? 'map-pin', color: z.kind === 'STAGE' ? '#d6f33c' : '#9aa3ad', group: zoneGroup[z.kind] ?? 'Areas',
    }));
    // Stages are listed as zones (where the crowd stands); emergency exits are not destinations.
    const venues: Destination[] = b.venues.filter((v) => v.kind !== 'STAGE' && v.kind !== 'EXIT').map((v) => ({
      kind: 'VENUE', id: v.id, name: v.name, sub: v.zoneId ? zoneName.get(v.zoneId) ?? '' : '', lat: v.lat, lng: v.lng,
      icon: VENUE_META[v.kind].icon, color: VENUE_META[v.kind].color, group: venueGroup[v.kind] ?? 'Areas',
    }));
    return [...zones, ...venues];
  });

  readonly density = computed(() => new Map(this.store.crowd().map((c) => [c.zoneId, c.densityPct])));

  readonly startOptions = computed(() => (this.store.bundle()?.venues ?? []).filter((v) => v.kind === 'ENTRANCE'));

  readonly origin = computed<{ lat: number; lng: number } | null>(() => {
    const s = this.start();
    if (s !== 'me') { const v = this.startOptions().find((x) => x.id === s); return v ? { lat: v.lat, lng: v.lng } : null; }
    return this.location.position();
  });

  readonly fromLabel = computed(() => {
    const s = this.start();
    if (s !== 'me') return `From ${this.startOptions().find((x) => x.id === s)?.name ?? 'gate'}`;
    const p = this.location.position();
    return !p ? 'Finding your location…' : p.simulated ? 'From your demo location' : 'From your location';
  });

  readonly route = computed<RouteResult | null>(() => {
    const w = this.walk(), d = this.dest(), from = this.origin();
    if (!w || !d || !from) return null;
    return w.route(from, d, this.density(), this.avoidCrowds());
  });
  readonly routePoints = computed(() => this.route()?.points ?? null);

  readonly results = computed(() => {
    const q = this.query().trim().toLowerCase();
    const w = this.walk(), from = this.location.position();
    let list = this.destinations();
    if (q) list = list.filter((d) => `${d.name} ${d.sub} ${d.group}`.toLowerCase().includes(q));
    const withDist = list.map((d) => ({ d, m: w && from ? Math.round(w.distance(from, d)) : null }));
    // Same-name places (4× "Water Refill"): keep the closest one in the list.
    const seen = new Map<string, { d: Destination; m: number | null }>();
    for (const x of withDist) {
      const k = x.d.name;
      const cur = seen.get(k);
      if (!cur || (x.m ?? 1e9) < (cur.m ?? 1e9)) seen.set(k, x);
    }
    const out = [...seen.values()];
    // Searching: best name match first ("food corner" → Food Corner, not Vegan Corner). Browsing: by group, then distance.
    const rank = (d: Destination) => { const n = d.name.toLowerCase(); return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3; };
    out.sort((a, b) => (q ? rank(a.d) - rank(b.d) : 0) || GROUP_ORDER.indexOf(a.d.group) - GROUP_ORDER.indexOf(b.d.group) || (a.m ?? 0) - (b.m ?? 0));
    return out.slice(0, q ? 30 : 60);
  });

  openSearch() {
    this.close();
    this.picking.set(true);
    this.query.set('');
    if (!this.location.position()) this.locate(false);
    setTimeout(() => this.searchBox()?.nativeElement.focus(), 350);
  }

  async navigateTo(d: Destination) {
    this.picking.set(false);
    this.selectedZone.set(null);
    this.selectedVenue.set(null);
    this.choosingStart.set(false);
    this.dest.set(d);
    navigator.vibrate?.(12);
    if (this.start() === 'me' && !this.location.position()) await this.locate(false);
  }

  /** Route to the nearest place of a kind, by walking time (crowd-aware), not straight-line distance. */
  async goNearest(key: string) {
    const quick = QUICK.find((x) => x.key === key);
    const w = this.walk();
    if (!quick || !w) return;
    if (this.start() === 'me' && !this.location.position()) await this.locate(false);
    const from = this.origin();
    const b = this.store.bundle();
    if (!b || !from) return;
    const ids = new Set([
      ...b.venues.filter((v) => quick.venues.includes(v.kind)).map((v) => v.id),
      ...b.zones.filter((z) => quick.zones?.includes(z.kind)).map((z) => z.id),
    ]);
    const cands = this.destinations().filter((d) => ids.has(d.id));
    let best: Destination | null = null, bestMin = Infinity;
    for (const d of cands) {
      const r = w.route(from, d, this.density(), this.avoidCrowds());
      if (r && r.minutes * 100 + r.meters / 10 < bestMin) { bestMin = r.minutes * 100 + r.meters / 10; best = d; }
    }
    if (best) this.navigateTo(best);
  }

  endNav() {
    this.dest.set(null);
    this.choosingStart.set(false);
  }

  setStart(id: string) {
    this.start.set(id);
    this.choosingStart.set(false);
    if (id === 'me' && !this.location.position()) this.locate(false);
  }

  directionsToZone(z: ZoneView) {
    const d = this.destinations().find((x) => x.id === z.id);
    if (d) this.navigateTo(d);
  }

  directionsToVenue(v: VenueView) {
    const d = this.destinations().find((x) => x.id === v.id)
      ?? { kind: 'VENUE' as const, id: v.id, name: v.name, sub: '', lat: v.lat, lng: v.lng, icon: VENUE_META[v.kind].icon, color: VENUE_META[v.kind].color, group: 'Areas' };
    this.navigateTo(d);
  }

  // ───────────── zone / venue sheets

  selectZone(z: ZoneView) {
    if (this.dest()) return; // while navigating, taps on the map don't replace the route sheet
    this.selectedVenue.set(null);
    this.selectedZone.set(z);
    this.expanded.set(false);
    this.map()?.flyToZone(z.id);
    navigator.vibrate?.(10);
  }

  selectVenue(id: string) {
    const v = this.store.bundle()?.venues.find((x) => x.id === id) ?? null;
    if (this.dest() && v) { this.directionsToVenue(v); return; }
    this.selectedZone.set(null);
    this.selectedVenue.set(v);
    if (v) this.map()?.flyTo(v.lat, v.lng, 18);
  }

  close() {
    this.selectedZone.set(null);
    this.selectedVenue.set(null);
  }

  async locate(fly = true) {
    this.locating.set(true);
    const p = await this.location.locate();
    this.locating.set(false);
    if (p && fly) this.map()?.flyTo(p.lat, p.lng, 17.6);
  }

  reportHere() {
    const z = this.selectedZone();
    this.router.navigate(['/report'], { queryParams: z ? { zone: z.id } : {} });
  }

  onSearchInput(e: Event) { this.query.set((e.target as HTMLInputElement).value); }
}
