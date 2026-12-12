import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { MapBackdropComponent } from '@sw/shared/map';
import { ApiService, AuthService, BrandComponent, DemoAccount, FestivalSummary, IconComponent, errorMessage } from '@sw/shared';

/**
 * Control room sign-in over a slowly orbiting 3D view of the real festival town. The sign-in
 * form sits on the dark side of the gradient: password reveal, caps-lock hint, and the demo
 * accounts when the server runs in demo mode.
 */
@Component({
  selector: 'sw-login',
  imports: [ReactiveFormsModule, BrandComponent, IconComponent, MapBackdropComponent],
  template: `
    <sw-map-backdrop aria-hidden="true" />
    <div class="shade" aria-hidden="true"></div>

    <main class="wrap">
      <section class="panel-side">
        <sw-brand [size]="28" sub="Control" />

        <form class="form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <p class="eyebrow-l"><span></span> Festival control room</p>
          <h1>Welcome back.</h1>
          <p class="lead">Sign in to watch crowds, reports and help requests live.</p>

          <label class="fld" [class.bad]="invalid('email')">
            <span class="lb">Work email</span>
            <span class="in"><sw-icon name="mail" [size]="17" />
              <input type="email" formControlName="email" autocomplete="username" placeholder="name@festival.ro" [attr.aria-invalid]="invalid('email')" /></span>
            @if (invalid('email')) { <span class="error">Enter a valid email address.</span> }
          </label>
          <label class="fld" [class.bad]="invalid('password')">
            <span class="lb">Password</span>
            <span class="in"><sw-icon name="lock" [size]="17" />
              <input [type]="reveal() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" placeholder="Your password"
                     (keyup)="caps($event)" (keydown)="caps($event)" [attr.aria-invalid]="invalid('password')" />
              <button type="button" class="eye" (click)="reveal.set(!reveal())" [attr.aria-label]="reveal() ? 'Hide password' : 'Show password'">
                <sw-icon [name]="reveal() ? 'eye-off' : 'eye'" [size]="17" />
              </button></span>
            @if (capsOn()) { <span class="hint"><sw-icon name="triangle-alert" [size]="13" /> Caps Lock is on</span> }
            @if (invalid('password')) { <span class="error">Enter your password.</span> }
          </label>

          @if (error()) { <p class="err" role="alert"><sw-icon name="circle-alert" [size]="16" /> {{ error() }}</p> }
          <button class="btn primary lg block go" type="submit" [disabled]="busy()">
            @if (busy()) { <sw-icon name="loader" class="spin" [size]="18" /> Signing in… } @else { Sign in <sw-icon name="arrow-right" [size]="17" /> }
          </button>

          @if (demo().length) {
            <div class="demo">
              <p class="sep">Or try a demo account</p>
              <div class="accts">
                @for (d of demo(); track d.key) {
                  <button type="button" class="acct" (click)="demoLogin(d)" [disabled]="busy()">
                    <span class="av" [style.--h]="hue(d.key)">{{ d.label.charAt(0) }}</span>
                    <span class="t"><b>{{ name(d.label) }}</b><small>{{ role(d.label) }}</small></span>
                    <sw-icon name="arrow-right" [size]="15" class="ar" />
                  </button>
                }
              </div>
            </div>
          }
        </form>

        <p class="foot"><sw-icon name="shield-check" [size]="14" /> Staff and organizers only · every action is audited</p>
      </section>

      <aside class="live" aria-hidden="true">
        @if (festival(); as f) {
          <div class="chip-live" [class.on]="f.status === 'LIVE'">
            <span class="dot"></span><b>{{ f.status === 'LIVE' ? 'LIVE' : f.status === 'UPCOMING' ? 'SOON' : 'ENDED' }}</b>
            <span class="sepv"></span><span>{{ f.name }}</span><span class="sepv"></span><span class="clock">{{ clock() }}</span>
          </div>
        }
        <p class="cap">{{ festival()?.locationName ?? 'Costinești, Constanța' }} · map © OpenStreetMap contributors</p>
      </aside>
    </main>
  `,
  styles: [`
    :host { display: block; position: relative; z-index: 1; min-height: 100vh; overflow: hidden; background: #0b0c0e; }
    sw-map-backdrop { position: fixed; }
    .shade { position: fixed; inset: 0; pointer-events: none;
      background:
        linear-gradient(90deg, rgba(9,10,12,.97) 0%, rgba(9,10,12,.92) 30%, rgba(9,10,12,.55) 50%, rgba(9,10,12,.12) 72%, rgba(9,10,12,.3) 100%),
        linear-gradient(0deg, rgba(9,10,12,.85) 0%, transparent 30%); }
    .wrap { position: relative; min-height: 100vh; display: grid; grid-template-columns: minmax(380px, 520px) 1fr; }
    .panel-side { display: flex; flex-direction: column; padding: 40px 56px 32px; gap: 24px; }
    .form { margin: auto 0; display: flex; flex-direction: column; gap: 16px; max-width: 400px; width: 100%; }
    .eyebrow-l { display: inline-flex; align-items: center; gap: 10px; font: 600 12px var(--sw-font); letter-spacing: .14em; text-transform: uppercase; color: var(--sw-lime); }
    .eyebrow-l span { width: 22px; height: 2px; background: var(--sw-lime); border-radius: 2px; }
    h1 { font-size: 44px; line-height: 1.02; letter-spacing: -0.04em; font-weight: 640; margin-top: -4px; }
    .lead { color: var(--sw-text-2); font-size: 15px; line-height: 1.5; margin: -6px 0 8px; }
    .fld { display: flex; flex-direction: column; gap: 7px; }
    .lb { font-size: 13px; font-weight: 540; color: var(--sw-text-2); }
    .in { display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 6px 0 16px; border-radius: 14px; background: rgba(255,255,255,.05);
      border: 1px solid rgba(255,255,255,.14); color: var(--sw-text-3); transition: border-color .2s, box-shadow .2s, background .2s; }
    .in:focus-within { border-color: rgba(var(--sw-lime-rgb), .75); box-shadow: 0 0 0 4px rgba(var(--sw-lime-rgb), .12); background: rgba(255,255,255,.07); color: var(--sw-lime); }
    .bad .in { border-color: rgba(255, 77, 109, .6); }
    .in input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: var(--sw-text); font: 500 15px var(--sw-font); }
    .in input::placeholder { color: var(--sw-text-3); }
    .eye { width: 40px; height: 40px; border-radius: 10px; border: 0; background: transparent; color: var(--sw-text-3); display: grid; place-items: center; cursor: pointer; }
    .eye:hover { background: var(--sw-surface-2); color: var(--sw-text); }
    .error { font-size: 12.5px; color: #ffa3b1; }
    .hint { display: inline-flex; gap: 6px; align-items: center; font-size: 12.5px; color: #ffd59a; }
    .err { display: flex; gap: 8px; align-items: center; color: #ffb3c0; font-size: 13.5px; padding: 10px 12px; border-radius: 12px; background: rgba(255,77,109,.1); border: 1px solid rgba(255,77,109,.3); }
    .go { height: 54px; border-radius: 14px; font-size: 16px; margin-top: 4px; box-shadow: 0 14px 34px -14px rgba(214,243,60,.7); }
    .sep { color: var(--sw-text-3); font-size: 12.5px; margin: 10px 0 10px; }
    .accts { display: grid; gap: 8px; }
    .acct { display: flex; align-items: center; gap: 12px; padding: 10px 14px 10px 10px; border-radius: 14px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.035);
      color: var(--sw-text); cursor: pointer; text-align: left; transition: border-color .15s, background .15s; }
    .acct:hover:not(:disabled) { border-color: rgba(var(--sw-lime-rgb), .5); background: rgba(255,255,255,.07); }
    .acct:hover:not(:disabled) .ar { color: var(--sw-lime); transform: translateX(2px); }
    .acct .av { width: 36px; height: 36px; border-radius: 11px; display: grid; place-items: center; flex: none; font: 700 14px var(--sw-font-display);
      background: hsl(var(--h) 70% 60% / .18); color: hsl(var(--h) 85% 74%); }
    .acct .t { flex: 1; display: grid; gap: 1px; min-width: 0; }
    .acct b { font-size: 14px; } .acct small { font-size: 12px; color: var(--sw-text-3); }
    .ar { color: var(--sw-text-3); transition: transform .15s, color .15s; }
    .foot { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--sw-text-3); }
    .live { position: relative; display: flex; flex-direction: column; justify-content: flex-end; align-items: flex-end; padding: 32px 40px; gap: 10px; }
    .chip-live { display: inline-flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: 999px; font-size: 13px; color: var(--sw-text);
      background: rgba(12,13,16,.72); border: 1px solid rgba(255,255,255,.14); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }
    .chip-live b { font-size: 11.5px; letter-spacing: .12em; color: var(--sw-text-2); }
    .chip-live.on b { color: #ff8fa3; }
    .chip-live .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sw-text-3); }
    .chip-live.on .dot { background: var(--sw-red); color: var(--sw-red); animation: sw-pulse 1.8s infinite; }
    .sepv { width: 1px; height: 14px; background: rgba(255,255,255,.18); }
    .clock { font: 600 13px var(--sw-font-code); color: var(--sw-text-2); }
    .cap { font-size: 11.5px; color: rgba(243,244,239,.5); }
    @media (max-width: 900px) {
      .wrap { grid-template-columns: 1fr; } .live { display: none; }
      .panel-side { padding: 32px 24px; }
      .shade { background: linear-gradient(180deg, rgba(9,10,12,.75) 0%, rgba(9,10,12,.94) 45%); }
      h1 { font-size: 36px; }
    }
    @media (prefers-reduced-motion: reduce) { .chip-live.on .dot { animation: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  readonly busy = signal(false);
  readonly reveal = signal(false);
  readonly capsOn = signal(false);
  readonly error = signal<string | null>(null);
  readonly demo = signal<DemoAccount[]>([]);
  readonly festival = signal<FestivalSummary | null>(null);
  private readonly now = signal(new Date());
  readonly clock = computed(() => this.now().toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' }));
  private timer = 0;

  ngOnInit() {
    // Demo accounts exist only when the server runs with demo mode on.
    this.auth.demoAccounts().then((l) => this.demo.set(l.filter((d) => d.role !== 'PARTICIPANT'))).catch(() => undefined);
    firstValueFrom(this.api.festivals())
      .then((l) => this.festival.set(l.find((f) => f.status === 'LIVE') ?? l.find((f) => f.status === 'UPCOMING') ?? l[0] ?? null))
      .catch(() => undefined);
    this.timer = window.setInterval(() => this.now.set(new Date()), 15_000);
  }

  ngOnDestroy() { clearInterval(this.timer); }

  invalid(name: 'email' | 'password') {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  caps(e: KeyboardEvent) { if (typeof e.getModifierState === 'function') this.capsOn.set(e.getModifierState('CapsLock')); }

  /** "Elena · Operations manager" → name / role. */
  name(label: string) { return label.split('·')[0].trim(); }
  role(label: string) { return label.split('·')[1]?.trim() ?? ''; }
  hue(key: string) { return [...key].reduce((a, ch) => a + ch.charCodeAt(0) * 37, 0) % 360; }

  async submit() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    await this.run(() => this.auth.login(this.form.getRawValue().email.trim(), this.form.getRawValue().password));
  }

  demoLogin(d: DemoAccount) { return this.run(() => this.auth.demoLogin(d.key)); }

  private async run(fn: () => Promise<unknown>) {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      if (!this.auth.isOrganizer()) { await this.auth.logout(); this.error.set('This account does not have control-room access.'); return; }
      await this.router.navigateByUrl('/overview', { replaceUrl: true });
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
