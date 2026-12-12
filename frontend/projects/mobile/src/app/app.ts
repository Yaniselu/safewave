import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { ToastHostComponent } from '@sw/shared';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, ToastHostComponent],
  template: `
    <div class="device">
      <ion-app><ion-router-outlet /></ion-app>
      <sw-toasts />
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
