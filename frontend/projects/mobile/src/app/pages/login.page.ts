import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthService, BrandComponent, IconComponent, errorMessage } from '@sw/shared';
import { SocialLoginComponent } from '../ui/social-login.component';

@Component({
  selector: 'sw-login',
  imports: [IonContent, ReactiveFormsModule, RouterLink, BrandComponent, IconComponent, SocialLoginComponent],
  template: `
    <ion-content [fullscreen]="true">
      <div class="page">
        <div class="hero">
          <img src="img/auth/osheaga-2010-crowd.jpg" alt="" />
          <a routerLink="/welcome" class="back" aria-label="Back"><sw-icon name="arrow-left" [size]="24" /></a>
        </div>
        <div class="card">
          <div class="logo"><sw-brand [size]="34" [label]="false" />SafeWave</div>
          <div class="inner">
            <h1>Welcome back!</h1>
            <p class="sub">Log in to see the live crowd map, call the right team when you need help and keep your festival on track.</p>
            <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
              <div class="fld">
                <label for="email">Email</label>
                <div class="box">
                  <input id="email" type="email" formControlName="email" autocomplete="email" inputmode="email" placeholder="you@example.com"
                         [class.bad]="form.controls.email.touched && form.controls.email.invalid" />
                </div>
                @if (form.controls.email.touched && form.controls.email.invalid) { <span class="error">Enter a valid email</span> }
              </div>
              <div class="fld">
                <label for="password">Password</label>
                <div class="box pw">
                  <input id="password" [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" placeholder="Your password"
                         [class.bad]="form.controls.password.touched && form.controls.password.invalid" />
                  <button type="button" class="eye" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
                    <sw-icon [name]="show() ? 'eye-off' : 'eye'" [size]="19" />
                  </button>
                </div>
              </div>
              <button type="button" class="forgot" (click)="forgot.set(!forgot())" [attr.aria-expanded]="forgot()">Forgot Password?</button>
              @if (forgot()) {
                <p class="note" role="status"><sw-icon name="info" [size]="16" />
                  <span>Password reset by email isn’t switched on yet. Ask the team at any festival Info point and they’ll help you get back in.</span></p>
              }
              @if (error()) { <p class="form-error" role="alert"><sw-icon name="circle-alert" [size]="16" /> {{ error() }}</p> }
              <button class="go sheen" type="submit" [disabled]="busy()">
                @if (busy()) { <sw-icon name="loader" class="spin" [size]="18" /> Logging in… } @else { Login }
              </button>
            </form>
            <sw-social-login [divider]="false" />
            <p class="alt">Don’t have an account? <a routerLink="/register">Register here</a></p>
          </div>
        </div>
      </div>
    </ion-content>
  `,
  styleUrl: './auth.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly show = signal(false);
  readonly forgot = signal(false);

  async submit() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.busy.set(true);
    this.error.set(null);
    try {
      const u = await this.auth.login(this.form.getRawValue().email, this.form.getRawValue().password);
      await this.router.navigateByUrl(u.selectedFestivalId ? '/home' : '/festivals', { replaceUrl: true });
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
