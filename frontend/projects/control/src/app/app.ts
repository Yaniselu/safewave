import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastHostComponent } from '@sw/shared';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastHostComponent],
  template: `<img class="sw-backdrop" src="assets/bg/festival-night.svg" alt="" aria-hidden="true" /><router-outlet /><sw-toasts />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
