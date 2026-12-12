import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { ToastHostComponent } from '@sw/shared';
import { NativeService } from './core/native.service';

const BACKDROP = 'assets/bg/festival-night.svg';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, ToastHostComponent],
  template: `
    <img class="sw-backdrop" [src]="backdrop" alt="" aria-hidden="true" />
    <div class="device">
      <ion-app><ion-router-outlet /></ion-app>
      <sw-toasts />
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly backdrop = BACKDROP;

  constructor() {
    inject(NativeService).init();
    // ion-content paints the same backdrop as its own background, so page transitions never show
    // two screens through each other. Resolved here against the base href (works under any path).
    document.documentElement.style.setProperty('--sw-backdrop-img', `url("${new URL(BACKDROP, document.baseURI).href}")`);
  }
}
