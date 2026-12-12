import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, ClosureView, IconComponent, LngLat, TimeAgoPipe, ToastService, ZoneView, errorMessage } from '@sw/shared';
import { FestivalMapComponent, MapPin, WalkRouter, loadWalkGraph } from '@sw/shared/map';
import { OpsStore } from '../core/ops.store';

const DEFAULT_EVAC = 'Please leave the festival calmly. Your phone shows the way to the nearest open exit. Follow staff in hi-vis vests.';

/**
 * Safety controls: close a zone or a stretch of walkway (participant routes go around it at once)
 * and evacuation mode (every phone switches to guidance towards the nearest open exit).
 */
@Component({
  selector: 'sw-safety',
  imports: [FormsModule, IconComponent, TimeAgoPipe, FestivalMapComponent],
  template: `
    <div class="page">
      <div class="page-title">
        <div><p class="eyebrow">Safety</p><h1>Closures & evacuation</h1>
          <p>Close an area and every participant route goes around it within seconds. Evacuation guides every phone to the nearest open exit.</p></div>
      </div>

      @if (store.evacuation().active) {
        <div class="evac-live" role="alert">
          <span class="ei"><sw-icon name="siren" [size]="22" /></span>
          <div class="grow"><b>Evacuation in progress</b><span>{{ store.evacuation().message }}</span>
            <small>Started {{ store.evacuation().startedAt | ago }} · every participant phone shows the exit route</small></div>
          @if (manager()) { <button class="btn light" (click)="confirmEnd.set(true)"><sw-icon name="circle-check" [size]="16" /> End evacuation</button> }
        </div>
      }

      <div class="layout">
        <section class="panel mapcard">
          @if (store.bundle(); as b) {
            <sw-festival-map [bundle]="b" [crowd]="store.crowd()" [closures]="store.closures()" [route]="preview()" [pins]="points()"
              [selectedZoneId]="mode() === 'ZONE' ? zoneId() || null : null" [showVenues]="true" [showHeat]="false"
              (zoneSelected)="onZone($event)" (mapClicked)="onMap($event)" />
          } @else { <div class="skeleton" style="position:absolute;inset:0"></div> }
          @if (manager()) {
            <div class="hint glass">
              @if (mode() === 'ZONE') { <sw-icon name="map-pin" [size]="14" /> Click a zone on the map, or pick it on the right }
              @else if (picks().length === 0) { <sw-icon name="map-pin" [size]="14" /> Click where the closed stretch starts }
              @else if (picks().length === 1) { <sw-icon name="map-pin" [size]="14" /> Now click where it ends }
              @else { <sw-icon name="route" [size]="14" /> {{ previewMeters() }} m of walkway selected }
            </div>
          }
        </section>

        <aside class="side">
          @if (manager()) {
            <section class="panel card">
              <div class="card-head"><h2><sw-icon name="construction" [size]="16" /> Close an area</h2></div>
              <div class="seg full">
                <button [class.on]="mode() === 'ZONE'" (click)="setMode('ZONE')">Whole zone</button>
                <button [class.on]="mode() === 'PATH'" (click)="setMode('PATH')">Walkway stretch</button>
              </div>
              @if (mode() === 'ZONE') {
                <label class="field"><span>Zone</span>
                  <select [ngModel]="zoneId()" (ngModelChange)="zoneId.set($event)">
                    <option value="">Choose a zone…</option>
                    @for (z of openZones(); track z.id) { <option [value]="z.id">{{ z.name }}</option> }
                  </select></label>
              } @else {
                <div class="picks">
                  <span class="chip" [class.lime]="picks().length > 0">Start @if (picks().length > 0) { ✓ }</span>
                  <span class="chip" [class.lime]="picks().length > 1">End @if (picks().length > 1) { ✓ }</span>
                  @if (picks().length) { <button class="btn sm ghost" (click)="picks.set([])"><sw-icon name="rotate-ccw" [size]="13" /> Reset</button> }
                </div>
                @if (walkError()) { <p class="err">The walkway network could not be loaded.</p> }
                @if (tooLong()) { <p class="err">That stretch is too long: close a shorter part, or the whole zone.</p> }
              }
              <label class="field"><span>Reason shown to participants</span>
                <input [ngModel]="reason()" (ngModelChange)="reason.set($event)" maxlength="200" placeholder="e.g. Flooding after the storm" /></label>
              <button class="btn primary block" (click)="close()" [disabled]="busy() || !canClose()"><sw-icon name="construction" [size]="16" /> Close and re-route everyone</button>
            </section>
          }

          <section class="panel card">
            <div class="card-head"><h2><sw-icon name="ban" [size]="16" /> Closed now</h2><span class="sub">{{ store.closures().length }}</span></div>
            @for (c of store.closures(); track c.id) {
              <div class="cl">
                <span class="ci"><sw-icon [name]="c.zoneId ? 'construction' : 'route'" [size]="15" /></span>
                <div class="grow"><b>{{ c.zoneName ?? 'Walkway stretch' }}</b><small>{{ c.reason }} · {{ c.createdAt | ago }}</small></div>
                @if (manager()) { <button class="btn sm" (click)="reopen(c)" [disabled]="busy()">Reopen</button> }
              </div>
            } @empty { <p class="faint small">Everything is open.</p> }
          </section>

          @if (manager() && !store.evacuation().active) {
            <section class="panel card evac">
              <div class="card-head"><h2><sw-icon name="siren" [size]="16" /> Evacuation</h2></div>
              <p class="muted small">Every participant phone switches to a full-screen route to the nearest open exit, with a critical alert and an inbox message. Use with the safety officer's decision only.</p>
              <label class="field"><span>Message</span>
                <textarea rows="3" maxlength="300" [ngModel]="evacMessage()" (ngModelChange)="evacMessage.set($event)"></textarea></label>
              <button class="btn danger block" (click)="confirmStart.set(true)" [disabled]="evacMessage().trim().length < 5"><sw-icon name="siren" [size]="16" /> Start evacuation…</button>
            </section>
          }
          <p class="faint small center">SAFEWAVE never replaces 112 or the safety officer. AI does not trigger any of this.</p>
        </aside>
      </div>
    </div>

    @if (confirmStart()) {
      <div class="modal-back" (click)="confirmStart.set(false)">
        <form class="modal danger" (click)="$event.stopPropagation()" (ngSubmit)="startEvac()">
          <h2><sw-icon name="siren" [size]="18" /> Start evacuation?</h2>
          <p class="muted small">This takes over every participant's screen right now. Type <b>EVACUATE</b> to confirm.</p>
          <input class="confirm mono" name="c" [ngModel]="confirmText()" (ngModelChange)="confirmText.set($event)" autocomplete="off" aria-label="Type EVACUATE to confirm" />
          <div class="acts"><button type="button" class="btn" (click)="confirmStart.set(false)">Back</button>
            <button class="btn danger" type="submit" [disabled]="busy() || confirmText().trim().toUpperCase() !== 'EVACUATE'">Start evacuation</button></div>
        </form>
      </div>
    }
    @if (confirmEnd()) {
      <div class="modal-back" (click)="confirmEnd.set(false)">
        <div class="modal" (click)="$event.stopPropagation()">
          <h2><sw-icon name="circle-check" [size]="18" /> End the evacuation?</h2>
          <p class="muted small">Phones show "All clear". The critical alert stays in the history.</p>
          <div class="acts"><button class="btn" (click)="confirmEnd.set(false)">Back</button><button class="btn primary" (click)="endEvac()" [disabled]="busy()">End evacuation</button></div>
        </div>
      </div>
    }
  `,
  styles: [`
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 16px; align-items: start; }
    .mapcard { position: relative; height: calc(100vh - 220px); min-height: 520px; overflow: hidden; padding: 0; }
    .mapcard sw-festival-map { position: absolute; inset: 0; }
    .hint { position: absolute; left: 14px; top: 14px; z-index: 5; display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 99px; font-size: 13px; }
    .side { display: flex; flex-direction: column; gap: 16px; }
    .side .card { display: flex; flex-direction: column; gap: 12px; }
    .seg.full { display: flex; } .seg.full button { flex: 1; }
    .picks { display: flex; gap: 8px; align-items: center; }
    .cl { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--sw-line); }
    .cl .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; } .cl small { font-size: 12px; color: var(--sw-text-3); }
    .ci { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,77,109,.14); color: #ff9cad; flex: none; }
    .evac { border-color: rgba(255,77,109,.35); }
    .small { font-size: 12.5px; } .center { text-align: center; }
    .err { color: #ff98aa; font-size: 13px; }
    .evac-live { display: flex; align-items: center; gap: 14px; padding: 16px 18px; margin-bottom: 16px; border-radius: 24px;
      background: linear-gradient(90deg, rgba(160, 12, 36, .55), rgba(160, 12, 36, .25)); border: 1px solid rgba(255, 77, 109, .6); }
    .evac-live .grow { flex: 1; display: flex; flex-direction: column; gap: 3px; } .evac-live b { font-size: 16px; } .evac-live span { color: #ffd3da; font-size: 14px; } .evac-live small { color: var(--sw-text-3); font-size: 12px; }
    .ei { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; background: #fff; color: #a00c24; flex: none; animation: sw-pulse 1.6s infinite; }
    .confirm { height: 46px; border-radius: 14px; border: 1px solid rgba(255,77,109,.5); background: var(--sw-bg-2); color: var(--sw-text); padding: 0 14px; font-size: 18px; letter-spacing: .12em; text-transform: uppercase; }
    @media (max-width: 1200px) { .layout { grid-template-columns: 1fr; } .mapcard { height: 460px; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SafetyPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly manager = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));

  readonly mode = signal<'ZONE' | 'PATH'>('ZONE');
  readonly zoneId = signal('');
  readonly reason = signal('');
  readonly picks = signal<{ lat: number; lng: number }[]>([]);
  readonly busy = signal(false);
  readonly walk = signal<WalkRouter | null>(null);
  readonly walkError = signal(false);
  readonly evacMessage = signal(DEFAULT_EVAC);
  readonly confirmStart = signal(false);
  readonly confirmEnd = signal(false);
  readonly confirmText = signal('');

  constructor() {
    effect(() => {
      const b = this.store.bundle();
      if (!b || untracked(this.walk)) return;
      loadWalkGraph().then((g) => this.walk.set(new WalkRouter(g, b.zones, { lat: b.festival.centerLat, lng: b.festival.centerLng })))
        .catch(() => this.walkError.set(true));
    });
    inject(DestroyRef).onDestroy(() => this.picks.set([]));
  }

  readonly openZones = computed(() => {
    const closed = new Set(this.store.closures().map((c) => c.zoneId));
    return this.store.zones().filter((z) => !closed.has(z.id));
  });

  /** The walkway stretch between the two clicks, following the paths (ignoring other closures). */
  readonly preview = computed<LngLat[] | null>(() => {
    const p = this.picks(), w = this.walk();
    if (this.mode() !== 'PATH' || p.length < 2 || !w) return null;
    w.setClosures([]);
    return w.route(p[0], p[1], new Map(), false)?.points.slice(1, -1) ?? null;
  });
  readonly previewMeters = computed(() => {
    const pts = this.preview();
    if (!pts) return 0;
    let m = 0;
    for (let i = 1; i < pts.length; i++) {
      const k = Math.cos((pts[i][1] * Math.PI) / 180);
      m += Math.hypot((pts[i][0] - pts[i - 1][0]) * k, pts[i][1] - pts[i - 1][1]) * 111_320;
    }
    return Math.round(m);
  });
  readonly points = computed<MapPin[]>(() => this.mode() === 'PATH'
    ? this.picks().map((p, i) => ({ id: `pick-${i}`, lat: p.lat, lng: p.lng, kind: 'report' as const, priority: 'CRITICAL' as const, label: i === 0 ? 'Start' : 'End' }))
    : []);
  readonly tooLong = computed(() => (this.preview()?.length ?? 0) > 60);
  readonly canClose = computed(() => this.reason().trim().length >= 3
    && (this.mode() === 'ZONE' ? !!this.zoneId() : (this.preview()?.length ?? 0) >= 2 && !this.tooLong()));

  setMode(m: 'ZONE' | 'PATH') { this.mode.set(m); this.picks.set([]); }

  onZone(z: ZoneView) { if (this.manager() && this.mode() === 'ZONE') this.zoneId.set(z.id); }

  onMap(at: { lat: number; lng: number }) {
    if (!this.manager() || this.mode() !== 'PATH') return;
    this.picks.update((l) => (l.length >= 2 ? [at] : [...l, at]));
  }

  async close() {
    const fid = this.store.festivalId();
    if (!fid || !this.canClose()) return;
    const body = this.mode() === 'ZONE'
      ? { zoneId: this.zoneId(), reason: this.reason().trim() }
      : { path: this.preview(), reason: this.reason().trim() };
    await this.run(async () => {
      const c = await firstValueFrom(this.api.closeArea(fid, body));
      this.store.closures.update((l) => [...l.filter((x) => x.id !== c.id), c]);
      this.toast.success(`${c.zoneName ?? 'Walkway'} closed`, 'Participant routes now go around it.');
      this.zoneId.set(''); this.reason.set(''); this.picks.set([]);
    });
  }

  async reopen(c: ClosureView) {
    await this.run(async () => {
      await firstValueFrom(this.api.reopenArea(c.id));
      this.store.closures.update((l) => l.filter((x) => x.id !== c.id));
      this.toast.success(`${c.zoneName ?? 'Walkway'} reopened`);
    });
  }

  async startEvac() {
    const fid = this.store.festivalId();
    if (!fid) return;
    await this.run(async () => {
      this.store.evacuation.set(await firstValueFrom(this.api.startEvacuation(fid, this.evacMessage().trim())));
      this.toast.success('Evacuation started', 'Every participant phone is showing the exit route.');
    });
    this.confirmStart.set(false);
    this.confirmText.set('');
  }

  async endEvac() {
    const fid = this.store.festivalId();
    if (!fid) return;
    await this.run(async () => {
      this.store.evacuation.set(await firstValueFrom(this.api.endEvacuation(fid)));
      this.toast.success('Evacuation ended', 'Phones show "All clear".');
    });
    this.confirmEnd.set(false);
  }

  private async run(fn: () => Promise<void>) {
    this.busy.set(true);
    try { await fn(); } catch (e) { this.toast.error('Action failed', errorMessage(e)); } finally { this.busy.set(false); }
  }
}
