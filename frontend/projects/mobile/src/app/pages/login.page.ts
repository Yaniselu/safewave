import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthService, BrandComponent, IconComponent, errorMessage } from '@sw/shared';

@Component({
  selector: 'sw-login',
  imports: [IonContent, ReactiveFormsModule, RouterLink, BrandComponent, IconComponent],
  template: `
    <ion-content>
      <div class="auth">
        <a routerLink="/welcome" class="back" aria-label="Back"><sw-icon name="arrow-left" /></a>
        <sw-brand [size]="30" />
        <h1>Welcome back</h1>
        <p class="muted">Sign in to see the live map and your reports.</p>
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="field">
            <label for="email">Email</label>
            <input id="email" type="email" formControlName="email" autocomplete="email" inputmode="email" placeholder="you@example.com" />
            @if (form.controls.email.touched && form.controls.email.invalid) { <span class="error">Enter a valid email</span> }
          </div>
          <div class="field">
            <label for="password">Password</label>
            <input id="password" type="password" formControlName="password" autocomplete="current-password" />
          </div>
          @if (error()) { <p class="form-error" role="alert"><sw-icon name="circle-alert" [size]="16" /> {{ error() }}</p> }
          <button class="btn primary lg block" type="submit" [disabled]="busy()">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>
        </form>
        <p class="alt">New here? <a routerLink="/register">Create an account</a></p>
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
