import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IconComponent } from '@sw/shared';
import { FestivalMapComponent, RouteResult, RouteStep, WalkRouter, bearing, loadWalkGraph, routeSteps } from '@sw/shared/map';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';
import { NativeService } from '../core/native.service';

/**
 * Evacuation mode: started by the organisers, it takes over every phone. Shows the walking route to
 * the nearest open exit (around closed areas), live with GPS. It never replaces 112.
 */
@Component({
  selector: 'sw-evacuate',
  imports: [FestivalMapComponent, IconComponent, RouterLink],
  template: `
    <div class="screen" [class.clear]="!store.evacuation().active">
      @if (store.bundle(); as b) {
        <sw-festival-map [bundle]="b" [crowd]="store.crowd()" [userLocation]="location.position()" [route]="route()?.points ?? null"
          [closures]="store.closures()" [showHeat]="false" [showVenues]="true" />
      }
      @if (store.evacuation().active) {
        <header class="top">
          <span class="badge"><sw-icon name="siren" [size]="16" /> Evacuation</span>
          <h1>Leave the festival calmly</h1>
          <p>{{ store.evacuation().message }}</p>
        </header>
        <section class="card">
          @if (route(); as r) {
            <div class="dir">
              <span class="ti"><sw-icon [name]="icon(next()?.kind ?? 'straight')" [size]="34" [stroke]="2.4" /></span>
              <div class="tt">
                <b class="mono">{{ next() ? (next()!.meters < 1000 ? next()!.meters + ' m' : (next()!.meters / 1000).toFixed(1) + ' km') : '' }}</b>
                <small>{{ next()?.text ?? 'Follow the green line' }}</small>
              </div>
            </div>
            <p class="to"><sw-icon name="door-open" [size]="16" /> <b>{{ exitName() }}</b> · {{ r.minutes }} min · {{ r.meters }} m
              @if (r.closedAvoided.length) { <span class="warn">· avoiding {{ r.closedAvoided.join(', ') }}</span> }</p>
          } @else if (routeError()) {
            <p class="to">Follow staff instructions and the exit signs. Routes are unavailable on this phone right now.</p>
          } @else {
            <div class="skeleton" style="height: 60px; border-radius: 18px"></div>
          }
          @if (location.position()?.simulated) { <p class="sim"><span class="sim-badge">Demo location</span> Your real position is used at the festival.</p> }
          <div class="acts">
            <a class="btn danger lg" href="tel:112"><sw-icon name="phone-call" [size]="17" /> Call 112</a>
            <a class="btn lg" routerLink="/help"><sw-icon name="hand-heart" [size]="17" /> I need help</a>
          </div>
          <p class="fine">Walk, don't run. Help others if you can. Staff in hi-vis vests are on every path.</p>
        </section>
      } @else {
        <section class="card done">
          <span class="ok"><sw-icon name="circle-check" [size]="34" /></span>
          <h1>All clear</h1>
          <p>There is no evacuation in progress. Follow festival announcements for updates.</p>
          <button class="btn primary lg block" (click)="home()">Back to the festival</button>
        </section>
      }
    </div>
  `,
  styles: [`
    :host { display: block; height: 100%; }
    .screen { position: absolute; inset: 0; background: #1a0508; overflow: hidden; }
    sw-festival-map { position: absolute; inset: 0; --sw-map-attrib-bottom: 20px; }
    .top { position: absolute; z-index: 5; top: 0; left: 0; right: 0; padding: calc(env(safe-area-inset-top, 0px) + 14px) 18px 22px;
      background: linear-gradient(180deg, rgba(150, 10, 32, .97) 0%, rgba(150, 10, 32, .88) 70%, rgba(150, 10, 32, 0) 100%); }
    .badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase;
      background: #fff; color: #9a0a22; padding: 6px 11px; border-radius: 99px; animation: blink 1.2s infinite; }
    @keyframes blink { 50% { opacity: .55; } }
    .top h1 { font-size: 25px; margin: 10px 0 4px; color: #fff; } .top p { color: #ffd7de; font-size: 14.5px; line-height: 1.4; }
    .card { position: absolute; z-index: 5; left: 10px; right: 10px; bottom: calc(env(safe-area-inset-bottom, 0px) + 12px); padding: 16px; border-radius: 28px;
      background: rgba(20, 21, 23, .94); border: 1px solid rgba(255, 77, 109, .45); box-shadow: 0 -20px 60px -20px #000; }
    .dir { display: flex; align-items: center; gap: 14px; }
    .ti { width: 64px; height: 64px; border-radius: 20px; display: grid; place-items: center; background: var(--sw-green); color: #00170d; flex: none; }
    .tt { display: flex; flex-direction: column; gap: 2px; } .tt b { font: 750 28px/1 var(--sw-font-display); } .tt small { font-size: 15.5px; color: var(--sw-text-2); font-weight: 560; }
    .to { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 12px 0 4px; font-size: 13.5px; color: var(--sw-text-2); } .to b { color: var(--sw-text); }
    .warn { color: #ffd98a; }
    .sim { font-size: 11.5px; color: var(--sw-text-3); margin-top: 6px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .acts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
    .fine { font-size: 12px; color: var(--sw-text-3); text-align: center; margin-top: 10px; }
    .done { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; border-color: rgba(47, 224, 155, .4); }
    .done h1 { font-size: 24px; } .done p { color: var(--sw-text-2); font-size: 14px; margin-bottom: 8px; }
    .ok { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-green); color: #00170d; }
    .clear { background: #0c0c0d; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EvacuatePage implements OnInit, OnDestroy {
  readonly store = inject(FestivalStore);
  readonly location = inject(LocationService);
  private readonly native = inject(NativeService);
  private readonly router = inject(Router);
  private readonly map = viewChild(FestivalMapComponent);
  private readonly walk = signal<WalkRouter | null>(null);
  readonly routeError = signal(false);
  private holding = false;
  private lastFollow = 0;

  constructor() {
    effect(() => {
      const b = this.store.bundle();
      if (!b || untracked(this.walk)) return;
      loadWalkGraph().then((g) => this.walk.set(new WalkRouter(g, b.zones, { lat: b.festival.centerLat, lng: b.festival.centerLng })))
        .catch(() => this.routeError.set(true));
    });
    effect(() => {
      const p = this.location.position(), r = this.route();
      if (!p || !r) return;
      untracked(() => {
        if (Date.now() - this.lastFollow < 1200) return;
        this.lastFollow = Date.now();
        const h = !p.simulated && p.heading != null ? p.heading : r.points.length > 1 ? bearing(r.points[0], r.points[Math.min(2, r.points.length - 1)]) : null;
        this.map()?.follow(p.lat, p.lng, h, 900);
      });
    });
  }

  /** The nearest open way out: emergency exits and gates, by walking distance around closures. */
  private readonly best = computed<{ route: RouteResult; name: string } | null>(() => {
    const w = this.walk(), b = this.store.bundle(), from = this.location.position();
    if (!w || !b || !from) return null;
    w.setClosures(this.store.closures());
    let best: { route: RouteResult; name: string } | null = null;
    for (const v of b.venues.filter((x) => x.kind === 'EXIT' || x.kind === 'ENTRANCE')) {
      const r = w.route(from, v, new Map(), false);
      if (r && (!best || r.meters < best.route.meters)) best = { route: r, name: v.name };
    }
    return best;
  });
  readonly route = computed(() => this.best()?.route ?? null);
  readonly exitName = computed(() => this.best()?.name ?? 'Nearest exit');
  readonly next = computed<RouteStep | null>(() => {
    const r = this.route();
    if (!r) return null;
    const steps = routeSteps(r.points, this.exitName());
    return steps.find((s) => s.kind !== 'straight' && s.meters > 4) ?? steps.at(-1) ?? null;
  });

  ngOnInit() {
    this.store.ensureLoaded();
    this.location.startLive();
    this.holding = true;
    if (!this.location.position()) this.location.locate();
  }

  ngOnDestroy() {
    if (this.holding) this.location.stopLive();
  }

  icon(kind: RouteStep['kind']): string {
    return kind === 'arrive' ? 'door-open' : kind.endsWith('left') ? (kind === 'slight-left' ? 'arrow-up-left' : 'corner-up-left')
      : kind.endsWith('right') ? (kind === 'slight-right' ? 'arrow-up-right' : 'corner-up-right') : 'arrow-up';
  }

  home() {
    this.native.tap();
    this.router.navigateByUrl('/home');
  }
}
