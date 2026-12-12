import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, BrandComponent, DemoAccount, FestivalSummary, IconComponent, errorMessage } from '@sw/shared';

interface Blip { x: number; y: number; r: number; c: string; d: string; label?: string }

/**
 * Control room sign-in. Left: a calm "radar" preview of what the control room watches (purely
 * decorative). Right: a focused sign-in card with password reveal, caps-lock hint and the demo
 * accounts when the server runs in demo mode.
 */
@Component({
  selector: 'sw-login',
  imports: [ReactiveFormsModule, BrandComponent, IconComponent],
  template: `
    <div class="wrap">
      <section class="hero" aria-hidden="true">
        <header class="hero-top">
          <sw-brand [size]="28" sub="Control" />
          <span class="sys"><i></i> All systems operational</span>
        </header>

        <div class="radar">
          <svg viewBox="-200 -200 400 400">
            <defs>
              <radialGradient id="rg" r="50%"><stop offset="0" stop-color="rgba(214,243,60,.10)" /><stop offset="1" stop-color="rgba(214,243,60,0)" /></radialGradient>
              <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="rgba(214,243,60,0)" /><stop offset="1" stop-color="rgba(214,243,60,.38)" /></linearGradient>
            </defs>
            <circle r="196" fill="url(#rg)" />
            @for (r of rings; track r) { <circle [attr.r]="r" class="ring" /> }
            <line x1="-196" y1="0" x2="196" y2="0" class="axis" /><line x1="0" y1="-196" x2="0" y2="196" class="axis" />
            <!-- Festival zones, stylised -->
            <path d="M-120 -40 L-40 -80 L10 -30 L-30 30 L-110 20 Z" class="zone" />
            <path d="M20 -110 L110 -90 L120 -20 L40 -10 Z" class="zone" />
            <path d="M-20 50 L70 20 L120 70 L50 130 L-30 110 Z" class="zone" />
            <path d="M-150 60 L-70 50 L-60 120 L-140 130 Z" class="zone" />
            <g class="sweep"><path d="M0 0 L196 0 A196 196 0 0 0 138.6 -138.6 Z" fill="url(#sweep)" /></g>
            @for (b of blips; track $index) {
              <circle [attr.cx]="b.x" [attr.cy]="b.y" [attr.r]="b.r" [attr.fill]="b.c" class="blip" [style.animation-delay]="b.d" />
            }
          </svg>
          @for (b of tags; track b.label) {
            <span class="tag" [style.left.%]="50 + b.x / 4" [style.top.%]="50 + b.y / 4" [style.--c]="b.c"><i></i>{{ b.label }}</span>
          }
        </div>

        <div class="copy">
          <h1>Calm control,<br /><span>even at peak crowd.</span></h1>
          <p>Live density, participant reports and help requests in one room. AI triages and explains; your team makes every call.</p>
          <div class="feats">
            <span><sw-icon name="activity" [size]="15" /> Realtime map & feed</span>
            <span><sw-icon name="brain" [size]="15" /> AI triage & forecasts</span>
            <span><sw-icon name="shield-check" [size]="15" /> Audited, role-based</span>
          </div>
        </div>
      </section>

      <section class="side">
        <div class="mobile-brand"><sw-brand [size]="26" sub="Control" /></div>
        <form class="card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          @if (festival(); as f) {
            <div class="fest" [class.live]="f.status === 'LIVE'">
              <span class="dot"></span>
              <span class="ft"><b>{{ f.name }}</b><small>{{ f.status === 'LIVE' ? 'Live now' : f.status === 'UPCOMING' ? 'Upcoming' : 'Ended' }} · {{ f.locationName }}</small></span>
              <span class="clock">{{ clock() }}</span>
            </div>
          }
          <div class="head">
            <h2>Sign in to the control room</h2>
            <p>For festival staff and organizers.</p>
          </div>

          <label class="fld" [class.bad]="invalid('email')">
            <span class="lb">Work email</span>
            <span class="in"><sw-icon name="mail" [size]="17" />
              <input type="email" formControlName="email" autocomplete="username" placeholder="name@festival.ro" [attr.aria-invalid]="invalid('email')" /></span>
            @if (invalid('email')) { <span class="error">Enter a valid email address.</span> }
          </label>
          <label class="fld" [class.bad]="invalid('password')">
            <span class="lb">Password</span>
            <span class="in"><sw-icon name="lock" [size]="17" />
              <input [type]="reveal() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" placeholder="••••••••"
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
              <div class="sep"><span>Demo accounts</span></div>
              <div class="accts">
                @for (d of demo(); track d.key) {
                  <button type="button" class="acct" (click)="demoLogin(d)" [disabled]="busy()">
                    <span class="av" [style.--h]="hue(d.key)">{{ d.label.charAt(0) }}</span>
                    <span class="t"><b>{{ name(d.label) }}</b><small>{{ role(d.label) }}</small></span>
                  </button>
                }
              </div>
            </div>
          }
          <p class="foot"><sw-icon name="shield-check" [size]="14" /> Sessions are encrypted and every action is audited.</p>
        </form>
      </section>
    </div>
  `,
  styles: [`
    :host { display: block; position: relative; z-index: 1; min-height: 100vh;
      background:
        radial-gradient(900px 600px at 12% 10%, rgba(214, 243, 60, .07), transparent 60%),
        radial-gradient(800px 700px at 100% 100%, rgba(143, 179, 255, .07), transparent 60%),
        #0a0b0d; }
    :host::before { content: ''; position: absolute; inset: 0; pointer-events: none; opacity: .5;
      background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
      background-size: 44px 44px; mask-image: radial-gradient(ellipse at 30% 40%, #000 20%, transparent 75%); }
    .wrap { position: relative; min-height: 100vh; display: grid; grid-template-columns: 1.2fr minmax(420px, 1fr); }

    .hero { position: relative; padding: 36px 56px 48px; display: flex; flex-direction: column; gap: 28px; overflow: hidden; }
    .hero-top { display: flex; align-items: center; justify-content: space-between; }
    .sys { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--sw-text-2); padding: 6px 12px; border-radius: 999px; border: 1px solid var(--sw-line); background: rgba(255,255,255,.03); }
    .sys i { width: 7px; height: 7px; border-radius: 50%; background: var(--sw-green); box-shadow: 0 0 0 0 rgba(47,224,155,.6); animation: sw-pulse 2s infinite; color: var(--sw-green); }
    .radar { position: relative; width: min(46vh, 440px); aspect-ratio: 1; margin: auto auto 0; }
    .radar svg { width: 100%; height: 100%; overflow: visible; }
    .ring { fill: none; stroke: rgba(255,255,255,.08); stroke-width: 1; }
    .axis { stroke: rgba(255,255,255,.05); stroke-dasharray: 3 5; }
    .zone { fill: rgba(255,255,255,.025); stroke: rgba(214,243,60,.25); stroke-width: 1; stroke-dasharray: 4 3; }
    .sweep { transform-origin: 0 0; animation: sw-sweep 6s linear infinite; }
    @keyframes sw-sweep { to { transform: rotate(360deg); } }
    .blip { animation: sw-blip 6s ease-in-out infinite; }
    @keyframes sw-blip { 0%, 100% { opacity: .25; } 12% { opacity: 1; } 50% { opacity: .55; } }
    .tag { position: absolute; transform: translate(10px, -50%); display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
      font: 600 11.5px/1 var(--sw-font); color: var(--sw-text); padding: 6px 10px; border-radius: 999px;
      background: rgba(14, 15, 18, .85); border: 1px solid color-mix(in srgb, var(--c) 45%, transparent); box-shadow: 0 8px 20px -10px rgba(0,0,0,.8); }
    .tag i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
    .copy { max-width: 560px; }
    h1 { font-size: clamp(30px, 3.2vw, 46px); line-height: 1.05; letter-spacing: -0.035em; font-weight: 600; }
    h1 span { color: var(--sw-lime); }
    .copy p { margin-top: 14px; font-size: 15px; line-height: 1.6; color: var(--sw-text-2); max-width: 480px; }
    .feats { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
    .feats span { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--sw-text-2); padding: 7px 12px; border-radius: 999px; border: 1px solid var(--sw-line); background: rgba(255,255,255,.03); }
    .feats sw-icon { color: var(--sw-lime); }

    .side { display: grid; place-items: center; padding: 32px; border-left: 1px solid var(--sw-line); background: rgba(12, 13, 15, .72); }
    .mobile-brand { display: none; }
    .card { width: min(420px, 100%); display: flex; flex-direction: column; gap: 16px; }
    .fest { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 16px; border: 1px solid var(--sw-line); background: rgba(255,255,255,.03); }
    .fest .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sw-text-3); flex: none; }
    .fest.live .dot { background: var(--sw-red); color: var(--sw-red); animation: sw-pulse 1.8s infinite; }
    .ft { flex: 1; display: grid; gap: 2px; min-width: 0; }
    .ft b { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ft small { font-size: 12px; color: var(--sw-text-3); }
    .clock { font: 600 13px var(--sw-font-code); color: var(--sw-text-2); }
    .head h2 { font-size: 26px; letter-spacing: -0.03em; font-weight: 600; line-height: 1.15; }
    .head p { color: var(--sw-text-3); font-size: 14px; margin-top: 6px; }
    .fld { display: flex; flex-direction: column; gap: 7px; }
    .lb { font-size: 13px; font-weight: 540; color: var(--sw-text-2); }
    .in { display: flex; align-items: center; gap: 10px; height: 50px; padding: 0 6px 0 15px; border-radius: 14px; background: rgba(255,255,255,.04);
      border: 1px solid var(--sw-line-strong); color: var(--sw-text-3); transition: border-color .2s, box-shadow .2s, background .2s; }
    .in:focus-within { border-color: rgba(var(--sw-lime-rgb), .7); box-shadow: 0 0 0 4px rgba(var(--sw-lime-rgb), .12); background: rgba(255,255,255,.06); color: var(--sw-lime); }
    .bad .in { border-color: rgba(255, 77, 109, .6); }
    .in input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: var(--sw-text); font: 500 15px var(--sw-font); }
    .in input::placeholder { color: var(--sw-text-3); }
    .eye { width: 38px; height: 38px; border-radius: 10px; border: 0; background: transparent; color: var(--sw-text-3); display: grid; place-items: center; cursor: pointer; }
    .eye:hover { background: var(--sw-surface-2); color: var(--sw-text); }
    .error { font-size: 12.5px; color: #ffa3b1; }
    .hint { display: inline-flex; gap: 6px; align-items: center; font-size: 12.5px; color: #ffd59a; }
    .err { display: flex; gap: 8px; align-items: center; color: #ffb3c0; font-size: 13.5px; padding: 10px 12px; border-radius: 12px; background: rgba(255,77,109,.1); border: 1px solid rgba(255,77,109,.3); }
    .go { height: 52px; border-radius: 14px; font-size: 15.5px; margin-top: 2px; }
    .sep { display: flex; align-items: center; gap: 12px; color: var(--sw-text-3); font: 600 11px var(--sw-font); text-transform: uppercase; letter-spacing: .12em; margin: 4px 0 10px; }
    .sep::before, .sep::after { content: ''; flex: 1; height: 1px; background: var(--sw-line); }
    .accts { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
    .acct { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; border: 1px solid var(--sw-line); background: rgba(255,255,255,.03);
      color: var(--sw-text); cursor: pointer; text-align: left; transition: border-color .15s, background .15s, transform .15s; }
    .acct:hover:not(:disabled) { border-color: rgba(var(--sw-lime-rgb), .45); background: rgba(255,255,255,.06); transform: translateY(-1px); }
    .acct .av { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex: none; font: 700 14px var(--sw-font-display);
      background: hsl(var(--h) 70% 60% / .18); color: hsl(var(--h) 85% 72%); }
    .acct .t { display: grid; gap: 1px; min-width: 0; }
    .acct b { font-size: 13.5px; } .acct small { font-size: 11.5px; color: var(--sw-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .foot { display: flex; align-items: center; justify-content: center; gap: 7px; font-size: 12px; color: var(--sw-text-3); margin-top: 6px; }
    @media (max-width: 980px) {
      .wrap { grid-template-columns: 1fr; } .hero { display: none; }
      .side { border-left: 0; background: transparent; align-content: start; padding-top: 48px; gap: 28px; }
      .mobile-brand { display: block; width: min(420px, 100%); }
    }
    @media (prefers-reduced-motion: reduce) { .sweep, .blip, .sys i, .fest.live .dot { animation: none; } }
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

  readonly rings = [49, 98, 147, 196];
  readonly blips: Blip[] = [
    { x: -70, y: -20, r: 7, c: '#ff4d6d', d: '0.4s' }, { x: -55, y: -35, r: 4, c: '#ff8a3d', d: '0.5s' }, { x: -90, y: 0, r: 4, c: '#ffc93d', d: '0.6s' },
    { x: 70, y: -60, r: 6, c: '#ffc93d', d: '1.2s' }, { x: 90, y: -40, r: 3.5, c: '#2fe09b', d: '1.3s' },
    { x: 40, y: 70, r: 5, c: '#2fe09b', d: '3.4s' }, { x: 75, y: 85, r: 4, c: '#2fe09b', d: '3.5s' }, { x: 10, y: 90, r: 3, c: '#2fe09b', d: '3.7s' },
    { x: -110, y: 95, r: 4.5, c: '#8fb3ff', d: '4.6s' }, { x: -20, y: -150, r: 3, c: '#2fe09b', d: '0.1s' }, { x: 150, y: 20, r: 3, c: '#2fe09b', d: '2.2s' },
  ];
  readonly tags = [
    { x: -70, y: -20, c: '#ff4d6d', label: 'Main Stage · 86%' },
    { x: 70, y: -60, c: '#ffc93d', label: 'Food Corner · 61%' },
    { x: 40, y: 70, c: '#2fe09b', label: 'Chill Garden · 24%' },
    { x: -110, y: 95, c: '#8fb3ff', label: 'Help request · 2 min' },
  ];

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
