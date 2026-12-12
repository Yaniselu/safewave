import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'sw-crowd-legend',
  template: `
    <div class="bar"></div>
    <div class="labels"><span>Free</span><span>Busy</span><span>Very busy</span></div>
    @if (simulated()) { <span class="sim-badge">Simulated sensors</span> }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 5px; min-width: 150px; }
    .bar { height: 6px; border-radius: 99px; background: linear-gradient(90deg, #2fe09b 0%, #b4e650 45%, #ffc93d 60%, #ff8a3d 75%, #ff4d6d 92%); }
    .labels { display: flex; justify-content: space-between; font: 500 10.5px/1 var(--sw-font-mono); color: var(--sw-text-3); }
    .sim-badge { align-self: flex-start; margin-top: 2px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CrowdLegendComponent {
  readonly simulated = input(true);
}
