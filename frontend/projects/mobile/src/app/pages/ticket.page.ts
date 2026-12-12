import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, IconComponent, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

/**
 * Links the account to a real ticket for this festival: the organiser imports ticket codes,
 * the participant types the code printed under the QR on their ticket. One ticket, one account.
 */
@Component({
  selector: 'sw-ticket',
  imports: [IonContent, FormsModule, RouterLink, IconComponent],
  template: `
    <ion-content>
      <div class="page-head">
        @if (first()) { <span></span> } @else { <a class="back" routerLink="/home" aria-label="Back"><sw-icon name="arrow-left" /></a> }
        <div><p class="eyebrow">{{ store.festival()?.name ?? 'Your festival' }}</p><h1>{{ store.ticket() ? 'Your festival pass' : 'Verify your ticket' }}</h1></div>
      </div>
      <div class="body">
        @if (store.ticket(); as t) {
          <div class="pass rise" [class.vip]="t.ticketType.toLowerCase().includes('vip')">
            <div class="shine"></div>
            <div class="row1"><span class="brand"><sw-icon name="waves" [size]="16" /> SAFEWAVE</span><span class="ok"><sw-icon name="badge-check" [size]="15" /> Verified</span></div>
            <h2>{{ t.festivalName }}</h2>
            <p class="type">{{ t.ticketType }}</p>
            <div class="cut"><i></i><span></span><i></i></div>
            <div class="row2">
              <div><small>Holder</small><b>{{ auth.user()?.displayName }}</b></div>
              <div><small>Verified</small><b>{{ verifiedOn(t.verifiedAt) }}</b></div>
            </div>
          </div>
          <div class="perks panel rise" style="--d: 1">
            <h3>What your verified ticket unlocks</h3>
            @for (p of perks; track p.t) { <p><span class="ic"><sw-icon [name]="p.i" [size]="16" /></span><span><b>{{ p.t }}</b><small>{{ p.d }}</small></span></p> }
          </div>
          <p class="faint small center">Show your original ticket at the gate. This pass links the ticket to your SAFEWAVE account; it is not an entry ticket.</p>
          <a class="btn primary block lg" routerLink="/home">Continue</a>
        } @else {
          <div class="hero rise">
            <div class="tk float"><sw-icon name="qr-code" [size]="42" /><i></i></div>
            <p>Enter the code printed under the QR code on your ticket or in your ticket e-mail. It links the ticket to your account so staff know you're a ticket holder when you ask for help.</p>
          </div>

          <form class="rise" style="--d: 1" (ngSubmit)="verify()">
            <label for="code">Ticket code</label>
            <input id="code" class="code" [class.bad]="!!error()" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text"
                   maxlength="32" placeholder="SW26-XXXX-XXXX" [ngModel]="code()" (ngModelChange)="onCode($event)" name="code" />
            @if (error()) { <p class="err" role="alert"><sw-icon name="circle-alert" [size]="15" /> {{ error() }}</p> }
            <button class="btn primary block lg sheen" type="submit" [disabled]="clean().length < 6 || busy()">
              <sw-icon [name]="busy() ? 'loader' : 'badge-check'" [class.spin]="busy()" /> {{ busy() ? 'Checking…' : 'Verify ticket' }}
            </button>
          </form>

          @if (demo()) {
            <button type="button" class="demo rise" style="--d: 2" (click)="onCode('SW26-DEMO-0042')">
              <span class="sim-badge">Demo</span> Use demo ticket <b>SW26-DEMO-0042</b>
            </button>
          }

          <div class="perks panel rise" style="--d: 3">
            <h3>Why verify?</h3>
            @for (p of perks; track p.t) { <p><span class="ic"><sw-icon [name]="p.i" [size]="16" /></span><span><b>{{ p.t }}</b><small>{{ p.d }}</small></span></p> }
          </div>
          @if (first()) { <button type="button" class="btn ghost block" (click)="skip()">Skip for now</button> }
          <p class="faint small center">We store only a one-way fingerprint of the code. You can use SAFEWAVE without verifying.</p>
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .body { padding: 4px 18px 40px; display: flex; flex-direction: column; gap: 14px; }
    .hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; padding: 8px 6px 0;
      p { color: var(--sw-text-2); font-size: 14px; line-height: 1.5; } }
    .tk { position: relative; width: 96px; height: 96px; border-radius: 28px; display: grid; place-items: center; color: #111214; background: var(--sw-lime);
      box-shadow: 0 20px 50px -20px rgba(214, 243, 60, .9);
      i { position: absolute; left: 14px; right: 14px; height: 2px; background: rgba(17, 18, 20, .65); border-radius: 2px; animation: scan 2.2s ease-in-out infinite; } }
    @keyframes scan { 0%, 100% { top: 22px; } 50% { top: 72px; } }
    form { display: flex; flex-direction: column; gap: 10px; label { font-size: 13px; color: var(--sw-text-2); } }
    .code { height: 58px; border-radius: 18px; text-align: center; font: 600 21px/1 ui-monospace, 'SF Mono', Menlo, monospace; letter-spacing: .12em; text-transform: uppercase;
      background: var(--sw-bg-2); border: 1px solid var(--sw-line-strong); color: var(--sw-text); transition: border-color .2s, box-shadow .2s;
      &:focus { outline: none; border-color: var(--sw-lime); box-shadow: 0 0 0 4px rgba(214, 243, 60, .15); }
      &.bad { border-color: #ff6b85; animation: sw-shake .4s; } }
    .err { display: flex; gap: 7px; align-items: center; color: #ffb3c1; font-size: 13px; }
    .demo { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px; border-radius: 999px; border: 1px dashed var(--sw-line-strong); background: transparent; color: var(--sw-text-2); font-size: 13px; cursor: pointer;
      b { color: var(--sw-text); font-family: ui-monospace, Menlo, monospace; } }
    .perks { padding: 16px; display: flex; flex-direction: column; gap: 12px; border-radius: 24px;
      h3 { font-size: 14.5px; }
      p { display: flex; gap: 12px; align-items: flex-start; } span:last-child { display: flex; flex-direction: column; gap: 1px; }
      b { font-size: 13.5px; } small { font-size: 12.5px; color: var(--sw-text-3); line-height: 1.35; }
      .ic { width: 32px; height: 32px; border-radius: 50%; flex: none; display: grid; place-items: center; background: rgba(214, 243, 60, .14); color: var(--sw-lime); } }
    .small { font-size: 12px; } .center { text-align: center; }
    .pass { position: relative; overflow: hidden; border-radius: 28px; padding: 18px 18px 16px; color: #111214;
      background: linear-gradient(135deg, #e6ff6a, #b8e03a 55%, #8fd14f); box-shadow: 0 30px 60px -28px rgba(214, 243, 60, .8);
      &.vip { background: linear-gradient(135deg, #ffe08a, #ffb84d 50%, #ff8a5c); box-shadow: 0 30px 60px -28px rgba(255, 170, 70, .8); }
      h2 { font-size: 26px; font-weight: 700; margin-top: 18px; letter-spacing: -.01em; }
      .type { font-weight: 600; opacity: .75; margin-top: 2px; }
      .row1 { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 700; letter-spacing: .06em; }
      .brand, .ok { display: flex; align-items: center; gap: 6px; } .ok { background: rgba(17, 18, 20, .85); color: #d6f33c; padding: 5px 10px; border-radius: 999px; letter-spacing: 0; }
      .cut { display: flex; align-items: center; margin: 16px -30px 12px; i { width: 26px; height: 26px; border-radius: 50%; background: #17181a; flex: none; } span { flex: 1; border-top: 2px dashed rgba(17, 18, 20, .3); } }
      .row2 { display: flex; gap: 20px; div { display: flex; flex-direction: column; } small { font-size: 11px; opacity: .65; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; } b { font-size: 15px; } } }
    .shine { position: absolute; inset: -40%; background: linear-gradient(115deg, transparent 40%, rgba(255, 255, 255, .55) 50%, transparent 60%); animation: shine 4.5s ease-in-out infinite; pointer-events: none; }
    @keyframes shine { 0% { transform: translateX(-60%); } 55%, 100% { transform: translateX(60%); } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketPage implements OnInit {
  readonly store = inject(FestivalStore);
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  /** ?first=1 when shown right after choosing a festival. */
  readonly firstParam = input<string | undefined>(undefined, { alias: 'first' });
  readonly first = computed(() => this.firstParam() === '1');
  readonly code = signal('');
  readonly clean = computed(() => this.code().toUpperCase().replace(/[^A-Z0-9]/g, ''));
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly demo = signal(false);
  readonly perks = [
    { i: 'shield-plus', t: 'Trusted help requests', d: 'Staff see you are a ticket holder, so your request is handled faster.' },
    { i: 'bell', t: 'Festival-only alerts', d: 'Weather, gate changes and safety messages for your festival.' },
    { i: 'map-pinned', t: 'Personal festival guide', d: 'The least crowded entrance, nearest water and medics, live.' },
  ];

  ngOnInit() {
    this.store.ensureLoaded();
    this.auth.demoAccounts().then((a) => this.demo.set(a.length > 0)).catch(() => undefined);
  }

  onCode(v: string) {
    // Auto-format as XXXX-XXXX-XXXX while typing.
    const c = (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
    this.code.set(c.match(/.{1,4}/g)?.join('-') ?? '');
    this.error.set(null);
  }

  async verify() {
    const fid = this.store.festivalId();
    if (!fid || this.clean().length < 6) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const t = await firstValueFrom(this.api.verifyTicket(fid, this.code()));
      this.store.tickets.update((l) => [t, ...l.filter((x) => x.festivalId !== t.festivalId)]);
      navigator.vibrate?.([30, 40, 30]);
    } catch (e) {
      this.error.set(errorMessage(e, 'Could not verify the ticket. Please try again.'));
      navigator.vibrate?.(120);
    } finally {
      this.busy.set(false);
    }
  }

  skip() { this.router.navigateByUrl('/home', { replaceUrl: true }); }

  verifiedOn(iso: string) {
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
}
