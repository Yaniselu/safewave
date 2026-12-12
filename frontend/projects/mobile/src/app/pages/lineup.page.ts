import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { IconComponent, PerformanceView } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';
import { LineupStore, REMIND_BEFORE_MIN, clock } from '../core/lineup.store';

const TZ = 'Europe/Bucharest';

@Component({
  selector: 'sw-lineup',
  imports: [IonContent, IonRefresher, IonRefresherContent, RouterLink, IconComponent],
  template: `
    <ion-content [fullscreen]="true">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="page-pad">
        <header class="hd">
          <a class="rb" routerLink="/home" aria-label="Back"><sw-icon name="chevron-left" [size]="20" /></a>
          <div class="grow"><p class="eyebrow">Line-up</p><h1>Who's playing</h1></div>
          <span class="live"><span class="dot pulse"></span> Live</span>
        </header>

        @if (festival.notice(); as n) {
          <div class="notice" [class.warn]="n.level === 'WARNING'" [class.delay]="n.level === 'DELAY'" role="status">
            <sw-icon [name]="n.level === 'DELAY' ? 'hourglass' : n.level === 'WARNING' ? 'triangle-alert' : 'megaphone'" [size]="17" />
            <span><b>Festival update</b>{{ n.text }}</span>
          </div>
        }

        @if (store.loading() && !store.sets().length) {
          <div class="skeleton" style="height: 168px; border-radius: 24px; margin-top: 14px"></div>
          <div class="skeleton" style="height: 64px; margin-top: 12px"></div><div class="skeleton" style="height: 64px; margin-top: 8px"></div>
        } @else if (store.error() && !store.sets().length) {
          <div class="empty"><sw-icon name="circle-alert" [size]="28" /><p class="title">{{ store.error() }}</p>
            <button class="btn" (click)="store.ensureLoaded(true)">Retry</button></div>
        } @else {
          <!-- Live now: one card per stage -->
          <div class="now" role="list" aria-label="Playing now on each stage">
            @for (s of store.live(); track s.stage.id) {
              <article class="card" role="listitem" [class.idle]="!s.now">
                <div class="ct"><span class="eyebrow">{{ s.stage.name }}</span>
                  @if (s.now) { <span class="onair"><span class="dot pulse"></span>On now</span> } @else { <span class="chip">Break</span> }</div>
                @if (s.now; as p) {
                  <h2>{{ p.artist }}</h2>
                  <p class="g">{{ p.genre ?? 'Live set' }}@if (p.delayMinutes > 0) { · <span class="late">+{{ p.delayMinutes }} min</span> }</p>
                  <div class="bar" role="progressbar" [attr.aria-valuenow]="pct(s.progress)" aria-valuemin="0" aria-valuemax="100"><i [style.width.%]="pct(s.progress)"></i></div>
                  <p class="tm mono"><span>{{ t(p.startsAt) }}</span><span>ends {{ t(p.endsAt) }}</span></p>
                } @else {
                  <h2 class="muted">Nothing on stage</h2>
                }
                @if (s.next; as n) {
                  <p class="next"><sw-icon name="clock" [size]="13" /> Next: <b>{{ n.artist }}</b> {{ inMin(n.startsAt) }}
                    @if (n.delayMinutes > 0) { <span class="late">· {{ n.delayMinutes }} min late</span> }</p>
                }
                @if (s.stage.zoneId) {
                  <a class="go" routerLink="/map" [queryParams]="{ to: s.stage.zoneId }" [attr.aria-label]="'Directions to ' + s.stage.name"><sw-icon name="navigation" [size]="15" /></a>
                }
              </article>
            }
          </div>

          @if (store.changes().length) {
            <h3 class="h"><sw-icon name="hourglass" [size]="15" /> Schedule changes</h3>
            @for (p of allChanges() ? store.changes() : store.changes().slice(0, 3); track p.id) {
              <div class="chg" [class.off]="p.status === 'CANCELLED'">
                <span class="chip" [class.red]="p.status === 'CANCELLED'" [class.yellow]="p.status === 'DELAYED'">{{ p.status === 'CANCELLED' ? 'Cancelled' : '+' + p.delayMinutes + ' min' }}</span>
                <span class="grow"><b>{{ p.artist }}</b><small>{{ p.stage }} · @if (p.status === 'DELAYED') { now {{ t(p.startsAt) }}, was {{ t(p.originalStartsAt) }} } @else { was {{ t(p.originalStartsAt) }} }
                  @if (p.note) { · {{ p.note }} }</small></span>
              </div>
            }
            @if (store.changes().length > 3 && !allChanges()) {
              <button class="earlier" (click)="allChanges.set(true)">Show all {{ store.changes().length }} changes</button>
            }
          }

          <div class="filters">
            <div class="seg" role="tablist">
              <button role="tab" [class.on]="tab() === 'all'" (click)="tab.set('all')">Schedule</button>
              <button role="tab" [class.on]="tab() === 'mine'" (click)="tab.set('mine')">My sets @if (store.favorites().length) { ({{ store.favorites().length }}) }</button>
            </div>
          </div>
          <div class="stages" role="group" aria-label="Filter by stage">
            <button class="sf" [class.on]="!stage()" (click)="stage.set(null)">All stages</button>
            @for (s of store.stages(); track s.id) { <button class="sf" [class.on]="stage() === s.id" (click)="stage.set(s.id)">{{ s.name }}</button> }
          </div>

          @if (hiddenPast() > 0) {
            <button class="earlier" (click)="showPast.set(true)"><sw-icon name="history" [size]="14" /> Show {{ hiddenPast() }} earlier sets</button>
          }

          @for (d of days(); track d.day) {
            <h3 class="day">{{ d.day }}</h3>
            @for (p of d.sets; track p.id) {
              <div class="set" [class.past]="isPast(p)" [class.live]="isLive(p)" [class.cancelled]="p.status === 'CANCELLED'">
                <div class="when mono">
                  <b>{{ t(p.startsAt) }}</b>
                  @if (p.delayMinutes > 0 && p.status !== 'CANCELLED') { <s>{{ t(p.originalStartsAt) }}</s> } @else { <small>{{ t(p.endsAt) }}</small> }
                </div>
                <div class="what">
                  <b>{{ p.artist }}</b>
                  <small>{{ p.stage }}@if (p.genre) { · {{ p.genre }} }</small>
                  @if (p.status === 'CANCELLED') { <span class="chip red">Cancelled@if (p.note) { · {{ p.note }} }</span> }
                  @else if (p.status === 'DELAYED') { <span class="chip yellow">{{ p.delayMinutes }} min late@if (p.note) { · {{ p.note }} }</span> }
                  @else if (isLive(p)) { <span class="chip lime"><span class="dot pulse"></span> On now</span> }
                </div>
                <button class="star" [class.on]="p.favorite" (click)="store.toggleFavorite(p)" [disabled]="p.status === 'CANCELLED' && !p.favorite"
                  [attr.aria-pressed]="p.favorite" [attr.aria-label]="(p.favorite ? 'Remove ' : 'Save ') + p.artist">
                  <sw-icon name="star" [size]="19" />
                </button>
              </div>
            }
          } @empty {
            <div class="empty">
              <sw-icon [name]="tab() === 'mine' ? 'star' : 'music'" [size]="28" />
              @if (tab() === 'mine') {
                <p class="title">No saved sets yet</p><p>Tap the star next to an artist. We'll remind you {{ remind }} min before and tell you if it runs late.</p>
              } @else { <p class="title">No sets to show</p> }
            </div>
          }
          <p class="foot faint">Times are festival time (Bucharest). Artists are fictional for this demo; delays come live from the organisers.</p>
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .hd { display: flex; align-items: center; gap: 12px; } .hd h1 { font-size: 26px; margin-top: 2px; } .grow { flex: 1; min-width: 0; }
    .rb { width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface); border: 1px solid var(--sw-line); flex: none; }
    .live { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--sw-lime); padding: 6px 11px; border-radius: 99px; background: rgba(214,243,60,.1); }
    .notice { display: flex; gap: 11px; align-items: flex-start; margin-top: 14px; padding: 13px 14px; border-radius: 20px; background: rgba(143,179,255,.1); border: 1px solid rgba(143,179,255,.3); color: #cfe0ff; }
    .notice span { display: flex; flex-direction: column; gap: 2px; font-size: 13.5px; } .notice b { color: var(--sw-text); font-size: 13px; }
    .notice.delay { background: rgba(255,201,61,.1); border-color: rgba(255,201,61,.35); color: #ffe5a3; }
    .notice.warn { background: rgba(255,77,109,.12); border-color: rgba(255,77,109,.4); color: #ffc2cc; }
    .now { display: flex; gap: 10px; overflow-x: auto; scroll-snap-type: x mandatory; margin: 16px -18px 0; padding: 0 18px 4px; scrollbar-width: none; }
    .now::-webkit-scrollbar { display: none; }
    .card { position: relative; flex: 0 0 82%; scroll-snap-align: start; padding: 16px; border-radius: 26px; min-height: 172px;
      background: radial-gradient(120% 90% at 100% 0%, rgba(214,243,60,.2), transparent 60%), var(--sw-surface); border: 1px solid rgba(214,243,60,.25); }
    .card.idle { background: var(--sw-surface); border-color: var(--sw-line); }
    .ct { display: flex; justify-content: space-between; align-items: center; }
    .onair { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; color: var(--sw-accent-ink); background: var(--sw-lime); padding: 4px 10px; border-radius: 99px; }
    .card h2 { font-size: 23px; margin: 12px 0 2px; letter-spacing: -.01em; padding-right: 40px; } .g { font-size: 13px; color: var(--sw-text-2); }
    .late { color: var(--sw-yellow); font-weight: 600; }
    .bar { height: 5px; border-radius: 99px; background: rgba(255,255,255,.1); margin: 14px 0 6px; overflow: hidden; } .bar i { display: block; height: 100%; background: var(--sw-lime); border-radius: 99px; transition: width .6s; }
    .tm { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--sw-text-3); }
    .next { font-size: 12.5px; color: var(--sw-text-2); margin-top: 10px; display: flex; align-items: center; gap: 5px; flex-wrap: wrap; } .next b { color: var(--sw-text); }
    .go { position: absolute; right: 14px; top: 46px; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-pill); color: var(--sw-pill-ink); }
    .h { display: flex; align-items: center; gap: 7px; font-size: 14.5px; margin: 22px 0 10px; color: var(--sw-text-2); }
    .chg { display: flex; gap: 10px; align-items: center; padding: 11px 12px; border-radius: 18px; margin-bottom: 6px; background: rgba(255,201,61,.06); border: 1px solid rgba(255,201,61,.2); }
    .chg.off { background: rgba(255,77,109,.06); border-color: rgba(255,77,109,.22); }
    .chg .grow { display: flex; flex-direction: column; gap: 2px; } .chg small { font-size: 12px; color: var(--sw-text-2); }
    .filters { margin-top: 22px; }
    .stages { display: flex; gap: 6px; overflow-x: auto; margin: 10px -18px 4px; padding: 0 18px; scrollbar-width: none; } .stages::-webkit-scrollbar { display: none; }
    .sf { flex: none; height: 32px; padding: 0 13px; border-radius: 99px; border: 1px solid var(--sw-line); background: var(--sw-surface); color: var(--sw-text-2); font: 540 12.5px var(--sw-font); }
    .sf.on { background: var(--sw-pill); color: var(--sw-pill-ink); border-color: transparent; }
    .earlier { display: flex; align-items: center; gap: 6px; margin: 12px auto 0; background: none; border: 0; color: var(--sw-text-3); font: 540 12.5px var(--sw-font); }
    .day { font-size: 12.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--sw-text-3); margin: 18px 0 8px; }
    .set { display: grid; grid-template-columns: 56px 1fr 44px; gap: 10px; align-items: center; padding: 11px 6px 11px 12px; border-radius: 18px; margin-bottom: 6px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .set.live { border-color: rgba(214,243,60,.45); background: rgba(214,243,60,.07); }
    .set.past { opacity: .5; } .set.cancelled .what b { text-decoration: line-through; color: var(--sw-text-3); }
    .when { display: flex; flex-direction: column; gap: 2px; } .when b { font-size: 15px; } .when small, .when s { font-size: 11.5px; color: var(--sw-text-3); }
    .what { display: flex; flex-direction: column; gap: 3px; min-width: 0; align-items: flex-start; } .what b { font-size: 15px; } .what small { font-size: 12px; color: var(--sw-text-2); }
    .what .chip { margin-top: 3px; height: 22px; font-size: 11px; white-space: normal; height: auto; padding: 3px 9px; }
    .star { width: 40px; height: 40px; border-radius: 50%; border: 0; background: none; color: var(--sw-text-3); display: grid; place-items: center; }
    .star.on { color: var(--sw-yellow); } .star.on ::ng-deep svg { fill: currentColor; }
    .star:active { transform: scale(.88); }
    .foot { font-size: 11.5px; text-align: center; margin-top: 18px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LineupPage implements OnInit {
  readonly store = inject(LineupStore);
  readonly festival = inject(FestivalStore);
  readonly tab = signal<'all' | 'mine'>('all');
  readonly stage = signal<string | null>(null);
  readonly showPast = signal(false);
  readonly allChanges = signal(false);
  readonly remind = REMIND_BEFORE_MIN;

  private readonly filtered = computed(() => {
    const st = this.stage();
    let l = this.tab() === 'mine' ? this.store.sets().filter((p) => p.favorite) : this.store.sets();
    if (st) l = l.filter((p) => p.stageId === st);
    return [...l].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.stage.localeCompare(b.stage));
  });
  readonly hiddenPast = computed(() => (this.showPast() ? 0 : this.filtered().filter((p) => this.isPast(p)).length));
  readonly days = computed(() => {
    const out: { day: string; sets: PerformanceView[] }[] = [];
    for (const p of this.filtered()) {
      if (!this.showPast() && this.isPast(p)) continue;
      const day = new Date(p.startsAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: TZ });
      const last = out[out.length - 1];
      if (last?.day === day) last.sets.push(p); else out.push({ day, sets: [p] });
    }
    return out;
  });

  ngOnInit() {
    this.festival.ensureLoaded();
    this.store.ensureLoaded();
  }

  async refresh(ev: CustomEvent) {
    await Promise.all([this.store.ensureLoaded(true), this.festival.ensureLoaded(true)]);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  t(iso: string) { return clock(iso); }
  pct(v: number) { return Math.round(v * 100); }
  isPast(p: PerformanceView) { return Date.parse(p.endsAt) <= this.store.now(); }
  isLive(p: PerformanceView) { const t = this.store.now(); return p.status !== 'CANCELLED' && Date.parse(p.startsAt) <= t && Date.parse(p.endsAt) > t; }
  inMin(iso: string) {
    const m = Math.round((Date.parse(iso) - this.store.now()) / 60_000);
    return m <= 0 ? 'now' : m < 60 ? `in ${m} min` : `at ${clock(iso)}`;
  }
}
