import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthService, BrandComponent, IconComponent, errorMessage, fieldErrors } from '@sw/shared';

@Component({
  selector: 'sw-register',
  imports: [IonContent, ReactiveFormsModule, RouterLink, BrandComponent, IconComponent],
  template: `
    <ion-content>
      <div class="auth">
        <a routerLink="/welcome" class="back" aria-label="Back"><sw-icon name="arrow-left" /></a>
        <sw-brand [size]="30" />
        <h1>Create your account</h1>
        <p class="muted">We only ask for what we need. Your email is never shown to other festival-goers.</p>
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="field">
            <label for="name">Name</label>
            <input id="name" formControlName="displayName" autocomplete="nickname" placeholder="How should staff call you?" />
            @if (form.controls.displayName.touched && form.controls.displayName.invalid) { <span class="error">2–60 characters</span> }
            @if (server()['displayName']) { <span class="error">{{ server()['displayName'] }}</span> }
          </div>
          <div class="field">
            <label for="email">Email</label>
            <input id="email" type="email" formControlName="email" autocomplete="email" inputmode="email" />
            @if (form.controls.email.touched && form.controls.email.invalid) { <span class="error">Enter a valid email</span> }
            @if (server()['email']) { <span class="error">{{ server()['email'] }}</span> }
          </div>
          <div class="field">
            <label for="password">Password</label>
            <input id="password" type="password" formControlName="password" autocomplete="new-password" />
            <span class="hint">At least 10 characters, with a letter and a number.</span>
            @if (form.controls.password.touched && form.controls.password.invalid) { <span class="error">Use at least 10 characters with letters and numbers</span> }
            @if (server()['password']) { <span class="error">{{ server()['password'] }}</span> }
          </div>
          @if (error()) { <p class="form-error" role="alert"><sw-icon name="circle-alert" [size]="16" /> {{ error() }}</p> }
          <button class="btn primary lg block" type="submit" [disabled]="busy()">{{ busy() ? 'Creating…' : 'Create account' }}</button>
        </form>
        <p class="alt">Already registered? <a routerLink="/login">Sign in</a></p>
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
