import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, BrandComponent, DemoAccount, IconComponent, errorMessage } from '@sw/shared';

@Component({
  selector: 'sw-login',
  imports: [ReactiveFormsModule, BrandComponent, IconComponent],
  template: `
    <div class="wrap">
      <section class="hero">
        <sw-brand [size]="30" sub="Control" />
        <div class="copy">
          <p class="eyebrow">Festival operations</p>
          <h1>See problems forming.<br /><span>Act before they spread.</span></h1>
          <p class="muted">Live crowd density, participant reports and help requests in one control room — with AI that triages and
            explains, while your team stays in charge of every decision.</p>
          <ul>
            <li><sw-icon name="activity" [size]="16" /> Realtime crowd map and incident feed</li>
            <li><sw-icon name="brain" [size]="16" /> AI classification, duplicate detection and risk forecasts</li>
            <li><sw-icon name="shield-check" [size]="16" /> Role-based access, audited actions</li>
          </ul>
        </div>
        <div class="pulse-grid" aria-hidden="true">
          @for (c of cells; track $index) { <i [style.background]="c.color" [style.animation-delay]="c.delay"></i> }
        </div>
      </section>

      <section class="form-side">
        <form class="panel glass box" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <h2>Sign in to Control</h2>
          <p class="faint sm">For festival staff and organizers only.</p>
          <label class="field">
            <span>Work email</span>
            <input type="email" formControlName="email" autocomplete="username" [attr.aria-invalid]="invalid('email')" />
            @if (invalid('email')) { <span class="error">Enter a valid email address.</span> }
          </label>
          <label class="field">
            <span>Password</span>
            <input type="password" formControlName="password" autocomplete="current-password" [attr.aria-invalid]="invalid('password')" />
            @if (invalid('password')) { <span class="error">Enter your password.</span> }
          </label>
          @if (error()) { <p class="err" role="alert"><sw-icon name="circle-alert" [size]="15" /> {{ error() }}</p> }
          <button class="btn primary lg block" type="submit" [disabled]="busy()">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>

          @if (demo().length) {
            <div class="demo">
              <div class="sep"><span>Hackathon demo</span></div>
              @for (d of demo(); track d.key) {
                <button type="button" class="acct" (click)="demoLogin(d)" [disabled]="busy()">
                  <span class="av">{{ d.label.charAt(0) }}</span>
                  <span class="t"><b>{{ d.label }}</b><small>{{ d.description }}</small></span>
                  <sw-icon name="arrow-right" [size]="16" />
                </button>
              }
            </div>
          }
        </form>
      </section>
    </div>
  `,
  styles: [`
    .wrap { min-height: 100vh; display: grid; grid-template-columns: 1.15fr 1fr; }
    .hero { position: relative; padding: 40px 56px; display: flex; flex-direction: column; overflow: hidden; }
    .copy { margin: auto 0; max-width: 520px; position: relative; z-index: 1; }
    h1 { font-size: clamp(32px, 3.4vw, 50px); line-height: 1.04; letter-spacing: -0.03em; margin: 12px 0 18px; }
    h1 span { background: linear-gradient(90deg, #d6f33c, #f3f4ef); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .copy > p { font-size: 15.5px; line-height: 1.6; }
    ul { list-style: none; padding: 0; margin: 26px 0 0; display: flex; flex-direction: column; gap: 10px; color: var(--sw-text-2); font-size: 14px; }
    li { display: flex; gap: 10px; align-items: center; } li sw-icon { color: var(--sw-cyan); }
    .pulse-grid { position: absolute; right: -40px; bottom: -40px; display: grid; grid-template-columns: repeat(14, 22px); gap: 6px; opacity: .55; transform: perspective(700px) rotateX(55deg) rotateZ(-30deg); }
    .pulse-grid i { width: 22px; height: 22px; border-radius: 5px; animation: glow 3.2s ease-in-out infinite; }
    @keyframes glow { 0%, 100% { opacity: .25; } 50% { opacity: .9; } }
    .form-side { display: grid; place-items: center; padding: 32px; }
    .box { width: min(440px, 100%); padding: 30px; border-radius: var(--sw-radius-l); display: flex; flex-direction: column; gap: 14px; }
    h2 { font-size: 21px; } .sm { font-size: 13px; margin-top: -8px; }
    .err { display: flex; gap: 6px; align-items: center; color: #ff98aa; font-size: 13.5px; }
    .sep { display: flex; align-items: center; gap: 10px; color: var(--sw-text-3); font: 600 11px var(--sw-font-mono); text-transform: uppercase; letter-spacing: .1em; margin: 6px 0 10px; }
    .sep::before, .sep::after { content: ''; flex: 1; height: 1px; background: var(--sw-line); }
    .demo { display: flex; flex-direction: column; gap: 8px; }
    .acct { display: flex; align-items: center; gap: 12px; padding: 7px 16px 7px 7px; border-radius: 999px; border: 1px solid var(--sw-line); background: var(--sw-surface); color: var(--sw-text); cursor: pointer; text-align: left; transition: border-color .15s; }
    .acct:hover:not(:disabled) { border-color: rgba(214, 243, 60, .45); background: var(--sw-surface-2); }
    .acct:hover:not(:disabled) .av { background: var(--sw-lime); color: var(--sw-accent-ink); }
    .acct .av { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface-3); flex: none; font: 700 13px var(--sw-font-display); }
    .acct .t { flex: 1; display: flex; flex-direction: column; } .acct b { font-size: 13.5px; } .acct small { font-size: 12px; color: var(--sw-text-3); }
    @media (max-width: 900px) { .wrap { grid-template-columns: 1fr; } .hero { display: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly demo = signal<DemoAccount[]>([]);
  readonly cells = Array.from({ length: 14 * 9 }, (_, i) => {
    const v = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const r = Math.abs(v);
    return { color: r > 0.86 ? '#ff4d6d' : r > 0.62 ? '#ffc93d' : '#2fe09b', delay: `${(r * 3).toFixed(2)}s` };
  });

  ngOnInit() {
    // Demo accounts exist only when the server runs with demo mode on.
    this.auth.demoAccounts().then((l) => this.demo.set(l.filter((d) => d.role !== 'PARTICIPANT'))).catch(() => undefined);
  }

  invalid(name: 'email' | 'password') {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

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
