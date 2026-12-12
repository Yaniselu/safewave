import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { IconComponent, SquadFriend, TimeAgoPipe, ToastService } from '@sw/shared';
import { FestivalStore, metres } from '../core/festival.store';
import { LocationService } from '../core/location.service';
import { NativeService } from '../core/native.service';
import { SquadStore, friendColor } from '../core/squad.store';
import { clock } from '../core/lineup.store';

@Component({
  selector: 'sw-squad',
  imports: [IonContent, IonRefresher, IonRefresherContent, RouterLink, IconComponent, TimeAgoPipe],
  template: `
    <ion-content [fullscreen]="true">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="page-pad">
        <header class="hd">
          <a class="rb" routerLink="/home" aria-label="Back"><sw-icon name="chevron-left" [size]="20" /></a>
          <div class="grow"><p class="eyebrow">Squad</p><h1>Your friends</h1></div>
          <a class="rb lime" routerLink="/map" [queryParams]="{ squad: 1 }" aria-label="See friends on the map"><sw-icon name="map" [size]="18" /></a>
        </header>

        @if (squad.loading() && !squad.view()) {
          <div class="skeleton" style="height: 150px; border-radius: 24px; margin-top: 16px"></div>
          <div class="skeleton" style="height: 70px; margin-top: 10px"></div>
        } @else if (squad.error() && !squad.view()) {
          <div class="empty"><sw-icon name="circle-alert" [size]="28" /><p class="title">{{ squad.error() }}</p><button class="btn" (click)="squad.ensureLoaded(true)">Retry</button></div>
        } @else if (squad.view(); as v) {
          <!-- Sharing: explicit, time-limited, ghost mode one tap away -->
          <section class="share" [class.on]="squad.sharing()">
            <div class="st">
              <span class="si"><sw-icon [name]="squad.sharing() ? 'radio' : 'ghost'" [size]="20" /></span>
              <div class="grow">
                <b>{{ squad.sharing() ? 'Sharing your location' : 'Ghost mode' }}</b>
                <small>@if (squad.sharing()) { Friends see you live@if (squad.sharingUntil(); as u) { until {{ t(u) }} } } @else { Nobody sees where you are }</small>
              </div>
              @if (squad.sharing()) { <span class="dot pulse" style="color: var(--sw-lime)"></span> }
            </div>
            <div class="opts" role="group" aria-label="Share my location">
              <button [class.on]="!squad.sharing()" (click)="squad.share(0)" [disabled]="squad.busy()"><sw-icon name="ghost" [size]="14" /> Off</button>
              <button (click)="squad.share(60)" [disabled]="squad.busy()">1 h</button>
              <button (click)="squad.share(180)" [disabled]="squad.busy()">3 h</button>
              <button (click)="squad.share(untilMorning())" [disabled]="squad.busy()">Till 6 am</button>
            </div>
            <p class="fine">Only friends you accepted can see you, and only while you share. It stops by itself.
              @if (location.position()?.simulated && squad.sharing()) { <span class="sim-badge">Demo location</span> }</p>
          </section>

          @if (squad.incoming().length) {
            <h3 class="h">Friend requests</h3>
            @for (r of squad.incoming(); track r.id) {
              <div class="row panel">
                <span class="av" [style.background]="color(r.userId)">{{ initials(r.name) }}</span>
                <div class="grow"><b>{{ r.name }}</b><small class="faint">wants to join your squad · {{ r.createdAt | ago }}</small></div>
                <button class="btn sm round" (click)="squad.dismiss(r.id)" [disabled]="squad.busy()" aria-label="Decline"><sw-icon name="x" [size]="16" /></button>
                <button class="btn sm primary" (click)="squad.accept(r.id)" [disabled]="squad.busy()"><sw-icon name="user-check" [size]="15" /> Accept</button>
              </div>
            }
          }

          <h3 class="h">Friends @if (v.friends.length) { <span class="faint">· {{ v.friends.length }}</span> }</h3>
          @for (f of v.friends; track f.userId) {
            <div class="row panel friend">
              <span class="av" [style.background]="color(f.userId)" [class.off]="!f.position">{{ initials(f.name) }}</span>
              <div class="grow">
                <b>{{ f.name }} @if (f.position?.simulated) { <span class="sim-badge">Simulated</span> }</b>
                @if (f.position; as p) {
                  <small>{{ away(p) }} · seen {{ p.updatedAt | ago }}</small>
                } @else {
                  <small class="faint">Not sharing right now</small>
                }
              </div>
              @if (f.position) {
                <a class="btn sm round" routerLink="/map" [queryParams]="{ friend: f.userId }" [attr.aria-label]="'Show ' + f.name + ' on the map'"><sw-icon name="locate" [size]="16" /></a>
                <a class="btn sm primary round" routerLink="/map" [queryParams]="{ friend: f.userId, go: 'friend' }" [attr.aria-label]="'Walk to ' + f.name"><sw-icon name="navigation" [size]="16" /></a>
              }
              <button class="btn sm ghost round" (click)="remove(f)" [attr.aria-label]="'Remove ' + f.name"><sw-icon name="user-x" [size]="16" /></button>
            </div>
          } @empty {
            <div class="empty"><sw-icon name="users" [size]="28" /><p class="title">No friends yet</p><p>Share your code below, or add a friend with theirs.</p></div>
          }
          @for (r of v.outgoing; track r.id) {
            <div class="row pending"><sw-icon name="hourglass" [size]="15" /><span class="grow">Waiting for <b>{{ r.name }}</b> to accept</span>
              <button class="btn sm ghost" (click)="squad.dismiss(r.id)" [disabled]="squad.busy()">Cancel</button></div>
          }

          <!-- Codes -->
          <section class="codes">
            <div class="mine panel">
              <span class="eyebrow">Your friend code</span>
              <div class="code mono" aria-live="polite">{{ v.friendCode }}</div>
              <div class="ca">
                <button class="btn sm" (click)="copy(v.friendCode)"><sw-icon name="copy" [size]="14" /> Copy</button>
                <button class="btn sm light" (click)="shareCode(v.friendCode)"><sw-icon name="share-2" [size]="14" /> Share</button>
              </div>
            </div>
            <form class="add panel" (submit)="add($event)">
              <span class="eyebrow">Add a friend</span>
              <input class="ci mono" [value]="code()" (input)="onCode($event)" maxlength="8" placeholder="ABCD2345" autocapitalize="characters"
                autocomplete="off" spellcheck="false" aria-label="Friend code" />
              <button class="btn sm primary block" type="submit" [disabled]="code().length < 8 || squad.busy()"><sw-icon name="user-plus" [size]="15" /> Send request</button>
            </form>
          </section>

          <!-- Meeting points -->
          <h3 class="h">Meeting points</h3>
          @for (m of v.meetups; track m.id) {
            <div class="row panel">
              <span class="mi"><sw-icon name="flag" [size]="16" /></span>
              <div class="grow"><b>{{ m.label }}</b><small class="faint">by {{ m.createdByName }}@if (m.meetAt) { · at {{ t(m.meetAt) }} } · until {{ t(m.expiresAt) }}</small></div>
              <a class="btn sm primary round" routerLink="/map" [queryParams]="{ meetup: m.id }" [attr.aria-label]="'Walk to ' + m.label"><sw-icon name="navigation" [size]="16" /></a>
              <button class="btn sm ghost round" (click)="squad.deleteMeetup(m.id)" [disabled]="squad.busy()" aria-label="Remove meeting point"><sw-icon name="trash" [size]="15" /></button>
            </div>
          }
          <form class="meet panel" (submit)="meet($event)">
            <input class="mt" [value]="label()" (input)="label.set($any($event.target).value)" maxlength="60" placeholder="e.g. By the big wheel" aria-label="Meeting point name" />
            <button class="btn sm light" type="submit" [disabled]="squad.busy() || !label().trim()"><sw-icon name="map-pin" [size]="15" /> Meet where I am</button>
          </form>
          <p class="fine c">Lost signal or a dead phone? Agree on a meeting point before the headliner, and use the Info tent as plan B.</p>
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .hd { display: flex; align-items: center; gap: 12px; } .hd h1 { font-size: 26px; margin-top: 2px; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .rb { width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface); border: 1px solid var(--sw-line); flex: none; }
    .rb.lime { background: var(--sw-lime); color: var(--sw-accent-ink); border-color: transparent; }
    .share { margin-top: 16px; padding: 16px; border-radius: 26px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .share.on { background: radial-gradient(120% 100% at 0% 0%, rgba(214,243,60,.16), transparent 60%), var(--sw-surface); border-color: rgba(214,243,60,.35); }
    .st { display: flex; align-items: center; gap: 12px; } .st small { font-size: 12.5px; color: var(--sw-text-2); }
    .si { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface-3); flex: none; }
    .share.on .si { background: var(--sw-lime); color: var(--sw-accent-ink); }
    .opts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 14px; }
    .opts button { height: 38px; border-radius: 14px; border: 1px solid var(--sw-line); background: var(--sw-surface-2); color: var(--sw-text); font: 560 13px var(--sw-font); display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
    .opts button.on { background: var(--sw-pill); color: var(--sw-pill-ink); }
    .opts button:active { transform: scale(.96); }
    .fine { font-size: 11.5px; color: var(--sw-text-3); margin-top: 10px; line-height: 1.45; } .fine.c { text-align: center; margin-top: 14px; }
    .h { font-size: 14.5px; margin: 22px 0 10px; color: var(--sw-text-2); }
    .row { display: flex; gap: 10px; align-items: center; padding: 11px 12px; margin-bottom: 8px; }
    .row small { font-size: 12.5px; color: var(--sw-text-2); } .row b { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .av { width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; flex: none; color: #0c0c0d; font: 800 14px var(--sw-font-display); box-shadow: 0 0 0 3px rgba(12,12,13,.6); }
    .av.off { filter: grayscale(.8); opacity: .6; }
    .mi { width: 42px; height: 42px; border-radius: 14px; display: grid; place-items: center; background: rgba(214,243,60,.14); color: var(--sw-lime); flex: none; }
    .pending { font-size: 13px; color: var(--sw-text-2); padding: 8px 12px; } .pending .grow { display: block; }
    .codes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 18px; }
    .mine, .add { padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .code { font-size: 22px; font-weight: 700; letter-spacing: .12em; color: var(--sw-lime); }
    .ca { display: flex; gap: 6px; } .ca .btn { flex: 1; padding: 0 8px; }
    .ci { width: 100%; height: 40px; border-radius: 14px; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); color: var(--sw-text); padding: 0 12px; font-size: 17px; letter-spacing: .1em; text-transform: uppercase; outline: none; }
    .ci:focus, .mt:focus { border-color: rgba(214,243,60,.6); }
    .meet { display: flex; gap: 8px; padding: 10px; align-items: center; }
    .mt { flex: 1; min-width: 0; height: 38px; border-radius: 14px; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); color: var(--sw-text); padding: 0 12px; font: inherit; outline: none; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SquadPage implements OnInit {
  readonly squad = inject(SquadStore);
  readonly location = inject(LocationService);
  private readonly festival = inject(FestivalStore);
  private readonly toast = inject(ToastService);
  private readonly native = inject(NativeService);
  readonly code = signal('');
  readonly label = signal('Meet here');
  readonly color = friendColor;
  private readonly me = computed(() => this.location.position());

  ngOnInit() {
    this.festival.ensureLoaded();
    this.squad.ensureLoaded(true);
    if (!this.location.position()) this.location.locate();
  }

  async refresh(ev: CustomEvent) {
    await this.squad.ensureLoaded(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  t(iso: string) { return clock(iso); }
  initials(name: string) { return name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }

  /** "140 m away · 2 min walk", straight-line from where you are. */
  away(p: { lat: number; lng: number }): string {
    const me = this.me();
    if (!me) return 'On the map';
    const m = Math.round(metres(me, p));
    if (m < 15) return 'Right next to you';
    const min = Math.max(1, Math.round((m * 1.3) / 1.25 / 60));
    return `${m < 1000 ? m + ' m' : (m / 1000).toFixed(1) + ' km'} away · ~${min} min walk`;
  }

  /** Minutes until 06:00 festival time (capped at 24 h). */
  untilMorning(): number {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Bucharest' }).formatToParts(now);
    const h = Number(parts.find((x) => x.type === 'hour')?.value ?? 0), m = Number(parts.find((x) => x.type === 'minute')?.value ?? 0);
    let mins = (6 * 60 - (h * 60 + m) + 1440) % 1440;
    if (mins < 30) mins += 1440;
    return Math.min(1440, mins);
  }

  onCode(e: Event) {
    const v = (e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    (e.target as HTMLInputElement).value = v;
    this.code.set(v);
  }

  async add(e: Event) {
    e.preventDefault();
    if (await this.squad.add(this.code())) this.code.set('');
  }

  async meet(e: Event) {
    e.preventDefault();
    const at = this.location.position() ?? (await this.location.locate());
    if (!at) { this.toast.error('No location yet', 'Turn on location and try again.'); return; }
    if (await this.squad.meetHere(this.label().trim(), at, null)) this.label.set('Meet here');
  }

  async remove(f: SquadFriend) {
    if (!confirm(`Remove ${f.name} from your squad? You will stop seeing each other.`)) return;
    await this.squad.remove(f);
  }

  async copy(code: string) {
    try { await navigator.clipboard.writeText(code); this.native.tap(); this.toast.success('Code copied', code); }
    catch { this.toast.show('info', 'Your code', code); }
  }

  async shareCode(code: string) {
    const text = `Add me on SAFEWAVE so we can find each other at the festival: ${code}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'My SAFEWAVE code', text }); } catch { /* cancelled */ }
    } else {
      this.copy(code);
    }
  }
}
