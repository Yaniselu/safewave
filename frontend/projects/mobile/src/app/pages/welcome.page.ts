import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthService, BrandComponent, IconComponent, errorMessage } from '@sw/shared';

@Component({
  selector: 'sw-welcome',
  imports: [IonContent, RouterLink, BrandComponent, IconComponent],
  template: `
    <ion-content [fullscreen]="true">
      <div class="wrap">
        <div class="rings" aria-hidden="true">
          <span></span><span></span><span></span>
          <i class="d d1"></i><i class="d d2"></i><i class="d d3"></i>
        </div>
        <sw-brand [size]="34" />
        <div class="copy">
          <p class="eyebrow">Festival companion</p>
          <h1>Feel the festival.<br /><em>Skip the crush.</em></h1>
          <p class="muted">See how busy each area is right now, report a problem in seconds and get help from the festival team when you need it.</p>
        </div>
        <ul class="points">
          <li><sw-icon name="map" /> Live crowd map, green to red</li>
          <li><sw-icon name="triangle-alert" /> Report issues with a photo</li>
          <li><sw-icon name="hand-heart" /> Request help from on-site staff</li>
        </ul>
        <div class="actions">
          <button class="btn primary lg block" (click)="demo()" [disabled]="busy()">
            <sw-icon name="play" /> {{ busy() ? 'Opening…' : 'Try the demo as Ana' }}
          </button>
          <div class="row">
            <a class="btn lg" routerLink="/login">Sign in</a>
            <a class="btn lg" routerLink="/register">Create account</a>
          </div>
          @if (error()) { <p class="err">{{ error() }}</p> }
          <p class="fine">SAFEWAVE does not replace emergency services. In an emergency call <strong>112</strong>.</p>
        </div>
      </div>
    </ion-content>
  `,
  styles: [`
    .wrap { min-height: 100%; display: flex; flex-direction: column; gap: 22px; padding: calc(env(safe-area-inset-top,0px) + 26px) 22px 28px; position: relative; overflow: hidden; }
    .rings { position: absolute; right: -120px; top: 60px; width: 360px; height: 360px; pointer-events: none; }
    .rings span { position: absolute; inset: 0; border-radius: 50%; border: 1px solid rgba(46,230,255,.18); animation: grow 6s linear infinite; }
    .rings span:nth-child(2) { animation-delay: 2s; } .rings span:nth-child(3) { animation-delay: 4s; }
    .rings .d { position: absolute; width: 10px; height: 10px; border-radius: 50%; }
    .d1 { left: 40%; top: 45%; background: #ff4d6d; box-shadow: 0 0 24px #ff4d6d; }
    .d2 { left: 22%; top: 70%; background: #ffc93d; box-shadow: 0 0 20px #ffc93d; }
    .d3 { left: 62%; top: 22%; background: #2fe09b; box-shadow: 0 0 20px #2fe09b; }
    @keyframes grow { from { transform: scale(.2); opacity: 1; } to { transform: scale(1.2); opacity: 0; } }
    .copy { margin-top: 64px; display: flex; flex-direction: column; gap: 12px; position: relative; }
    h1 { font-size: 40px; line-height: 1.02; font-weight: 720; letter-spacing: -0.035em; }
    h1 em { font-style: normal; background: linear-gradient(90deg, #2ee6ff, #3d7bff); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .points { list-style: none; padding: 0; margin: 4px 0 0; display: flex; flex-direction: column; gap: 10px; }
    .points li { display: flex; gap: 10px; align-items: center; color: var(--sw-text-2); font-size: 14.5px; }
    .points sw-icon { color: var(--sw-cyan); }
    .actions { margin-top: auto; display: flex; flex-direction: column; gap: 10px; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .fine { font-size: 12px; color: var(--sw-text-3); text-align: center; margin-top: 4px; }
    .err { color: #ff98aa; font-size: 13px; text-align: center; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomePage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async demo() {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.demoLogin('participant');
      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
