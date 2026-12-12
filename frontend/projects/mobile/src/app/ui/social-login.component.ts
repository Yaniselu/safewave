import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, IconComponent, errorMessage } from '@sw/shared';

/**
 * "Sign in with Google" and "Sign in with Apple" (or "Sign up with …"): same size, colour and
 * prominence (App Store guideline 4.8), white style on the dark card as both brands' guidelines ask.
 * The ID token comes from the native shell (Capacitor plugin) and is verified by the server; in a
 * plain browser the buttons explain that this sign-in isn't available yet.
 */
@Component({
  selector: 'sw-social-login',
  imports: [IconComponent],
  template: `
    <div class="social">
      <button type="button" class="google" (click)="go('google')" [disabled]="!!busy()" [attr.aria-label]="verb() + ' with Google'">
        @if (busy() === 'google') { <sw-icon name="loader" class="spin" [size]="18" /> } @else {
        <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
        </svg> }
        {{ verb() }} with Google
      </button>
      <button type="button" class="apple" (click)="go('apple')" [disabled]="!!busy()" [attr.aria-label]="verb() + ' with Apple'">
        @if (busy() === 'apple') { <sw-icon name="loader" class="spin" [size]="18" /> } @else {
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M16.37 1.43c0 1.14-.5 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.2-2.98.81-.94 2.15-1.64 3.25-1.68.03.13.06.28.06.43Zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C3.96 18.38 2.93 15.57 2.93 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.67.95 3.6.95.86 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45Z"/></svg> }
        {{ verb() }} with Apple
      </button>
      @if (error()) { <p class="msg" role="status"><sw-icon name="info" [size]="15" /> {{ error() }}</p> }
    </div>
    @if (divider()) { <div class="or"><span></span>or<span></span></div> }
  `,
  styles: [`
    :host { display: block; }
    .social { display: flex; flex-direction: column; gap: 10px; }
    button { height: 52px; border-radius: 999px; display: flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer;
      background: #fff; border: 1px solid #747775; transition: transform .15s var(--sw-ease), opacity .2s, box-shadow .25s; }
    button:active:not(:disabled) { transform: scale(.98); }
    button:hover:not(:disabled) { box-shadow: 0 10px 28px -14px rgba(255, 255, 255, .55); }
    button:disabled { opacity: .7; cursor: default; }
    .google { color: #1f1f1f; font: 500 15.5px/1 Roboto, system-ui, -apple-system, sans-serif; }
    .apple { color: #000; font: 600 15.5px/1 -apple-system, 'SF Pro Text', system-ui, sans-serif; }
    .msg { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; color: var(--sw-text-2); background: var(--sw-surface); border: 1px solid var(--sw-line); padding: 10px 12px; border-radius: 14px; animation: sw-rise .35s var(--sw-ease); line-height: 1.4; }
    .msg sw-icon { color: var(--sw-lime); margin-top: 1px; flex: none; }
    .or { display: flex; align-items: center; gap: 12px; margin: 18px 0 4px; color: var(--sw-text-3); font-size: 12.5px; }
    .or span { flex: 1; height: 1px; background: var(--sw-line); }
    .spin { animation: sw-spin 1s linear infinite; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SocialLoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly verb = input<'Sign in' | 'Sign up'>('Sign in');
  readonly divider = input(true);
  readonly busy = signal<'apple' | 'google' | null>(null);
  readonly error = signal<string | null>(null);

  async go(provider: 'apple' | 'google') {
    this.busy.set(provider);
    this.error.set(null);
    try {
      const user = await this.auth.socialLogin(provider);
      await this.router.navigateByUrl(user.selectedFestivalId ? '/home' : '/festivals', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
    } finally {
      this.busy.set(null);
    }
  }
}
