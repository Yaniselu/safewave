import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthService, BrandComponent, IconComponent, errorMessage, fieldErrors } from '@sw/shared';
import { SocialLoginComponent } from '../ui/social-login.component';

@Component({
  selector: 'sw-register',
  imports: [IonContent, ReactiveFormsModule, RouterLink, BrandComponent, IconComponent, SocialLoginComponent],
  template: `
    <ion-content [fullscreen]="true">
      <div class="page">
        <div class="hero">
          <img src="img/auth/beach-please-2022-night.jpg" alt="" style="object-position: 50% 58%" />
          <a routerLink="/welcome" class="back" aria-label="Back"><sw-icon name="arrow-left" [size]="24" /></a>
        </div>
        <div class="card">
          <div class="logo"><sw-brand [size]="34" [label]="false" />SafeWave</div>
          <div class="inner">
            <h1>Create your account</h1>
            <p class="sub">It takes a minute. Your email is never shown to other festival-goers.</p>
            <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
              <div class="fld">
                <label for="name">Name</label>
                <div class="box">
                  <input id="name" formControlName="displayName" autocomplete="nickname" placeholder="How should staff call you?"
                         [class.bad]="form.controls.displayName.touched && form.controls.displayName.invalid" />
                </div>
                @if (form.controls.displayName.touched && form.controls.displayName.invalid) { <span class="error">2–60 characters</span> }
                @if (server()['displayName']) { <span class="error">{{ server()['displayName'] }}</span> }
              </div>
              <div class="fld">
                <label for="email">Email</label>
                <div class="box">
                  <input id="email" type="email" formControlName="email" autocomplete="email" inputmode="email" placeholder="you@example.com"
                         [class.bad]="form.controls.email.touched && form.controls.email.invalid" />
                </div>
                @if (form.controls.email.touched && form.controls.email.invalid) { <span class="error">Enter a valid email</span> }
                @if (server()['email']) { <span class="error">{{ server()['email'] }}</span> }
              </div>
              <div class="fld">
                <label for="password">Password</label>
                <div class="box pw">
                  <input id="password" [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="new-password" placeholder="At least 10 characters"
                         [class.bad]="form.controls.password.touched && form.controls.password.invalid" />
                  <button type="button" class="eye" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
                    <sw-icon [name]="show() ? 'eye-off' : 'eye'" [size]="19" />
                  </button>
                </div>
                @if (form.controls.password.touched && form.controls.password.invalid) { <span class="error">Use at least 10 characters with letters and numbers</span> }
                @else { <span class="hint">Use a letter and a number.</span> }
                @if (server()['password']) { <span class="error">{{ server()['password'] }}</span> }
              </div>
              @if (error()) { <p class="form-error" role="alert"><sw-icon name="circle-alert" [size]="16" /> {{ error() }}</p> }
              <button class="go sheen" type="submit" [disabled]="busy()">
                @if (busy()) { <sw-icon name="loader" class="spin" [size]="18" /> Creating… } @else { Create account }
              </button>
            </form>
            <sw-social-login verb="Sign up" [divider]="false" />
            <p class="legal">By creating an account you agree to the <a href="/legal/terms.html" target="_blank" rel="noopener">Terms</a> and <a href="/legal/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</p>
            <p class="alt">Already have an account? <a routerLink="/login">Log in here</a></p>
          </div>
        </div>
      </div>
    </ion-content>
  `,
  styleUrl: './auth.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly form = inject(FormBuilder).nonNullable.group({
    displayName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128), Validators.pattern(/^(?=.*[A-Za-z])(?=.*\d).+$/)]],
  });
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly server = signal<Record<string, string>>({});
  readonly show = signal(false);

  async submit() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.busy.set(true);
    this.error.set(null);
    this.server.set({});
    try {
      const v = this.form.getRawValue();
      await this.auth.register(v.email, v.password, v.displayName);
      await this.router.navigateByUrl('/festivals', { replaceUrl: true });
    } catch (e) {
      const f = fieldErrors(e);
      this.server.set(f);
      if (!Object.keys(f).length) this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
