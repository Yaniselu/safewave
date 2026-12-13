import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  CrowdLegendComponent, IconComponent, LEVEL_LABEL, TimeAgoPipe, NumberTickerComponent, VENUE_META, VenueKind, VenueView, ZoneView,
  compact, densityColor,
} from '@sw/shared';
import { FestivalMapComponent, MapPin, RouteResult, RouteStep, WalkRouter, bearing, loadWalkGraph, routeSteps } from '@sw/shared/map';
import { RewardsStore } from '../rewards/rewards.store';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';
import { NativeService } from '../core/native.service';
import { SquadStore, friendColor, minutesUntilMorning } from '../core/squad.store';

/** Something you can walk to: a zone (stage, food corner…), a place (toilets, water…), a friend or a meeting point. */
export interface Destination { kind: 'ZONE' | 'VENUE' | 'FRIEND' | 'MEETUP'; id: string; name: string; sub: string; lat: number; lng: number; icon: string; color: string; group: string; }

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
  imports: [FestivalMapComponent, IconComponent, CrowdLegendComponent, NumberTickerComponent, RouterLink, TimeAgoPipe, DatePipe],
  templateUrl: './map.page.html',
  styleUrl: './map.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapPage {
  readonly store = inject(FestivalStore);
  readonly location = inject(LocationService);
  readonly squad = inject(SquadStore);
  private readonly native = inject(NativeService);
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
  readonly showFriends = signal(true);
  /** Live turn-by-turn: GPS on, camera follows, instructions update as you walk. */
  readonly live = signal(false);
  readonly arrived = signal(false);
  readonly voice = signal(true);
  /** Demo walk: moves a simulated position along the route (clearly labelled). */
  readonly demoWalk = signal(false);
  private demoTimer: ReturnType<typeof setInterval> | null = null;
  private lastSpoken = '';
  private lastFollow = 0;
  readonly people = computed(() => (this.showFriends() ? this.squad.people() : []));

  /** A place another screen asked us to show (e.g. a staff task): /map?lat=..&lng=..&label=.. */
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  readonly target = computed<MapPin[]>(() => {
    const q = this.params();
    const lat = Number(q?.get('lat')), lng = Number(q?.get('lng'));
    if (!q?.get('lat') || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [{ id: 'target', lat, lng, kind: 'help', priority: 'HIGH', label: q.get('label') ?? 'Task location' }];
  });

  constructor() {
    this.squad.ensureLoaded();
    inject(DestroyRef).onDestroy(() => this.stopLive());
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
      const friend = q.get('friend');
      const meetup = q.get('meetup');
      const squadView = q.get('squad');
      untracked(() => setTimeout(() => {
        if (friend) this.showPerson(friend, go === 'friend');
        else if (meetup) this.showPerson(`meetup:${meetup}`, true);
        else if (squadView) this.showSquad();
        else if (t) m.flyTo(t.lat, t.lng, 18.2);
        else if (to) { const d = this.destinations().find((x) => x.id === to); if (d) this.navigateTo(d); }
        else if (go && go !== 'friend' && walk) this.goNearest(go);
        else if (zone) { const z = zones.find((x) => x.id === zone); if (z) this.selectZone(z); }
        else if (nav) this.openSearch();
      }, 450));
    });
  }

  // ───────────── live navigation effects (registered in the field initialiser so they run in context)
  private readonly liveEffects = [
    // Walking to a friend: the destination moves with them.
    effect(() => {
      const d = this.dest();
      const people = this.squad.people();
      if (!d || (d.kind !== 'FRIEND' && d.kind !== 'MEETUP')) return;
      const p = people.find((x) => x.id === d.id);
      if (p && (Math.abs(p.lat - d.lat) > 0.00002 || Math.abs(p.lng - d.lng) > 0.00002)) untracked(() => this.dest.set({ ...d, lat: p.lat, lng: p.lng }));
    }),
    // Camera follows the walker; instructions are spoken near each turn; arrival ends the walk.
    effect(() => {
      const pos = this.location.position();
      const r = this.route();
      if (!this.live() || !pos || !r) return;
      untracked(() => this.onLiveFix(pos, r));
    }),
  ];

  readonly steps = computed<RouteStep[]>(() => {
    const r = this.route(), d = this.dest();
    return r && d ? routeSteps(r.points, d.name) : [];
  });
  /** The next manoeuvre worth announcing (skips "continue straight" unless it is all there is). */
  readonly nextStep = computed(() => this.steps().find((s) => s.kind !== 'straight' && s.meters > 4) ?? this.steps().at(-1) ?? null);
  readonly thenStep = computed(() => {
    const n = this.nextStep();
    const l = this.steps().filter((s) => s.kind !== 'straight');
    const i = n ? l.indexOf(n) : -1;
    return i >= 0 ? l[i + 1] ?? null : null;
  });
  readonly eta = computed(() => {
    const r = this.route();
    return r ? new Date(Date.now() + r.minutes * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
  });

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
    const w = this.walker(), d = this.dest(), from = this.origin();
    if (!w || !d || !from) return null;
    return w.route(from, d, this.density(), this.avoidCrowds());
  });
  /** The router with the current closures applied (re-applied whenever they change). */
  private readonly walker = computed(() => {
    const w = this.walk();
    const closures = this.store.closures();
    if (!w) return null;
    w.setClosures(closures);
    return { route: w.route.bind(w), distance: w.distance.bind(w), v: closures };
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
    this.selectedPerson.set(null);
    this.arrived.set(false);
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
    const w = this.walker();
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
    this.stopLive();
    this.dest.set(null);
    this.choosingStart.set(false);
    this.arrived.set(false);
  }

  // ───────────── live turn-by-turn

  startLive() {
    if (this.start() !== 'me') this.setStart('me');
    this.live.set(true);
    this.arrived.set(false);
    this.lastSpoken = '';
    this.location.startLive();
    this.native.thud();
    const p = this.location.position(), r = this.route();
    if (p && r) this.onLiveFix(p, r, true);
  }

  stopLive() {
    this.stopDemoWalk();
    if (this.live()) this.location.stopLive();
    this.live.set(false);
    try { speechSynthesis?.cancel(); } catch { /* no speech */ }
  }

  private onLiveFix(pos: { lat: number; lng: number; heading?: number | null; simulated: boolean }, r: RouteResult, force = false) {
    // Heading: the compass when it is real; otherwise the direction of the path ahead.
    const pathHeading = r.points.length > 1 ? bearing(r.points[0], r.points[Math.min(2, r.points.length - 1)]) : null;
    const heading = !pos.simulated && pos.heading != null ? pos.heading : pathHeading;
    const now = Date.now();
    if (force || now - this.lastFollow > 900) {
      this.lastFollow = now;
      this.map()?.follow(pos.lat, pos.lng, heading, this.demoWalk() ? 600 : 850);
    }
    if (r.meters <= 10) {
      if (!this.arrived()) {
        this.arrived.set(true);
        this.native.success();
        this.say(`You have arrived at ${this.dest()?.name ?? 'your destination'}`);
        this.stopDemoWalk();
      }
      return;
    }
    const n = this.nextStep();
    if (!n) return;
    const key = `${n.kind}:${n.at[0].toFixed(5)},${n.at[1].toFixed(5)}`;
    if (n.meters <= 25 && this.lastSpoken !== key) {
      this.lastSpoken = key;
      this.native.tap();
      this.say(n.kind === 'arrive' ? `${n.text} in ${Math.round(n.meters)} metres` : `In ${Math.round(n.meters)} metres, ${n.text.toLowerCase()}`);
    }
  }

  private say(text: string) {
    if (!this.voice() || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-GB';
      u.rate = 1.02;
      speechSynthesis.speak(u);
    } catch { /* no speech */ }
  }

  /** Demo only: walk the route at ~3× pace from a simulated position (labelled "Demo walk"). */
  startDemoWalk() {
    const r = this.route();
    if (!r || r.points.length < 2) return;
    if (!this.live()) this.startLive();
    const path = r.points.map(([lng, lat]) => ({ lat, lng }));
    let i = 0, along = 0;
    this.location.demoWalking.set(true);
    this.demoWalk.set(true);
    this.location.setSimulated({ ...path[0], heading: null });
    const step = 1.4 * 3 * 0.5;            // metres per tick (3× a relaxed walk, two ticks a second)
    this.demoTimer = setInterval(() => {
      let left = step;
      while (i < path.length - 1) {
        const seg = segMetres(path[i], path[i + 1]);
        if (along + left < seg) { along += left; break; }
        left -= seg - along; along = 0; i++;
      }
      if (i >= path.length - 1) { this.location.setSimulated({ ...path[path.length - 1], heading: null }); this.stopDemoWalk(); return; }
      const a = path[i], b = path[i + 1], f = along / Math.max(0.01, segMetres(a, b));
      this.location.setSimulated({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, heading: bearing([a.lng, a.lat], [b.lng, b.lat]) });
    }, 500);
  }

  stopDemoWalk() {
    if (this.demoTimer) clearInterval(this.demoTimer);
    this.demoTimer = null;
    this.demoWalk.set(false);
    this.location.demoWalking.set(false);
  }

  // ───────────── squad on the map

  /** Fly to a friend or meeting point; optionally start walking there. */
  showPerson(id: string, walk: boolean) {
    const p = this.squad.people().find((x) => x.id === id);
    if (!p) {
      // The squad may still be loading: try again once it is here.
      if (!this.squad.view()) setTimeout(() => this.showPerson(id, walk), 600);
      return;
    }
    this.showFriends.set(true);
    if (walk) {
      this.navigateTo({
        kind: p.kind === 'meetup' ? 'MEETUP' : 'FRIEND', id: p.id, name: p.name, sub: p.kind === 'meetup' ? 'Meeting point' : 'Friend',
        lat: p.lat, lng: p.lng, icon: p.kind === 'meetup' ? 'flag' : 'user', color: p.color, group: 'Squad',
      });
    } else {
      this.close();
      this.map()?.flyTo(p.lat, p.lng, 18.4);
    }
  }

  // ───────────── squad panel on the map
  /** The Squad panel: sharing, who is on the map, walk to a friend, add friends. */
  readonly squadOpen = signal(false);
  readonly friendColor = friendColor;
  readonly untilMorning = minutesUntilMorning;
  readonly squadOnMap = computed(() => this.squad.friends().filter((f) => f.position).length);

  toggleSquadPanel() {
    const open = !this.squadOpen();
    this.close();
    this.squadOpen.set(open);
    if (open) { this.squad.ensureLoaded(true); this.native.tap(); }
  }

  initials(name: string) { return name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }

  /** "140 m · 2 min" along the paths when the router is ready, otherwise straight-line. */
  friendAway(p: { lat: number; lng: number }): string {
    const me = this.location.position(), w = this.walk();
    if (!me) return 'On the map';
    const m = Math.round(w ? w.distance(me, p) : 0);
    if (m < 15) return 'Right next to you';
    const min = Math.max(1, Math.round(m / 1.25 / 60));
    return `${m < 1000 ? m + ' m' : (m / 1000).toFixed(1) + ' km'} · ~${min} min walk`;
  }

  findFriend(id: string) { this.squadOpen.set(false); this.showPerson(id, false); }
  walkToFriend(id: string) { this.squadOpen.set(false); this.showPerson(id, true); }

  showSquad() {
    this.showFriends.set(true);
    const first = this.squad.people().find((p) => p.kind === 'friend' && !p.stale) ?? this.squad.people()[0];
    if (first) this.map()?.flyTo(first.lat, first.lng, 17.4);
  }

  selectPerson(id: string) {
    const p = this.squad.people().find((x) => x.id === id);
    if (!p) return;
    this.selectedPerson.set(id);
    this.selectedZone.set(null);
    this.selectedVenue.set(null);
    this.native.tap();
  }
  readonly selectedPerson = signal<string | null>(null);
  readonly person = computed(() => {
    const id = this.selectedPerson();
    return id ? this.squad.people().find((p) => p.id === id) ?? null : null;
  });
  readonly personFriend = computed(() => this.squad.friends().find((f) => f.userId === this.selectedPerson()) ?? null);
  readonly personDistance = computed(() => {
    const p = this.person(), me = this.location.position(), w = this.walk();
    return p && me && w ? Math.round(w.distance(me, p)) : null;
  });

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
    this.selectedPerson.set(null);
    this.squadOpen.set(false);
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

  turnIcon(kind: RouteStep['kind']): string {
    return kind === 'arrive' ? 'flag' : kind === 'left' || kind === 'sharp-left' ? 'corner-up-left' : kind === 'right' || kind === 'sharp-right' ? 'corner-up-right'
      : kind === 'slight-left' ? 'arrow-up-left' : kind === 'slight-right' ? 'arrow-up-right' : 'arrow-up';
  }
}

function segMetres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lng - a.lng) * k, b.lat - a.lat) * 111_320;
}
