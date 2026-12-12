import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastHostComponent } from '@sw/shared';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastHostComponent],
  template: `<router-outlet /><sw-toasts />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
