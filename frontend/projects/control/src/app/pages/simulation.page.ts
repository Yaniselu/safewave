import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, IconComponent, ToastService, densityColor, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

/** Demo controls. Everything here acts on the SIMULATED sensor feed and seeded demo data only. */
@Component({
  selector: 'sw-simulation',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page narrow">
      <div class="page-title"><div><p class="eyebrow">Hackathon demo</p><h1>Simulation</h1>
        <p>Crowd density comes from a simulated sensor feed. These controls change only the simulation — never real data.</p></div>
        <span class="sim-badge">Simulated</span></div>

      @if (!isManager()) {
        <div class="panel empty"><sw-icon name="lock" [size]="26" /><p class="title">Managers only</p><p>Ask an operations manager to run simulation controls.</p></div>
      } @else {
        <section class="panel card">
          <div class="card-head"><h2><sw-icon name="refresh-cw" [size]="16" /> Reset demo</h2></div>
          <p class="muted">Clears reports, help requests, alerts and insights, re-seeds history and starts a surge at Main Stage — ready for the live demo flow.</p>
          <button class="btn danger" (click)="reset()" [disabled]="busy()"><sw-icon name="refresh-cw" [size]="15" /> {{ busy() ? 'Resetting…' : 'Reset demo data' }}</button>
        </section>

        <section class="panel card">
          <div class="card-head"><h2><sw-icon name="activity" [size]="16" /> Crowd surge</h2></div>
          <div class="form">
            <label class="field"><span>Zone</span>
              <select [ngModel]="zoneId()" (ngModelChange)="zoneId.set($event)">
                @for (z of store.zones(); track z.id) { <option [value]="z.id">{{ z.name }}</option> }
              </select></label>
            <label class="field"><span>Target density · <b [style.color]="color(density())">{{ density() }}%</b></span>
              <input type="range" min="5" max="100" step="1" [ngModel]="density()" (ngModelChange)="density.set(+$event)" /></label>
            <label class="field"><span>Duration</span>
              <select [ngModel]="minutes()" (ngModelChange)="minutes.set(+$event)">@for (m of [5, 10, 20, 40]; track m) { <option [value]="m">{{ m }} min</option> }</select></label>
          </div>
          <div class="row">
            <button class="btn primary" (click)="surge()" [disabled]="!zoneId() || busy()"><sw-icon name="zap" [size]="15" /> Start surge</button>
            <button class="btn" (click)="clear()" [disabled]="busy()">Clear all surges</button>
          </div>
          <p class="faint sm">The sensor feed ramps toward the target over a few minutes, so AI crowd-risk forecasts can react.</p>
        </section>
      }
    </div>
  `,
  styles: [`
    .page.narrow { max-width: 760px; }
    .card { margin-bottom: 16px; display: flex; flex-direction: column; gap: 12px; }
    .form { display: grid; grid-template-columns: 1fr 1.2fr 0.8fr; gap: 14px; align-items: end; }
    input[type=range] { accent-color: var(--sw-cyan); width: 100%; }
    .row { display: flex; gap: 8px; } .sm { font-size: 12.5px; }
    @media (max-width: 800px) { .form { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SimulationPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly isManager = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));
  readonly zoneId = signal('');
  readonly density = signal(90);
  readonly minutes = signal(20);
  readonly busy = signal(false);
  readonly color = densityColor;

  constructor() {
    // Default to the main stage (first stage zone) so a surge is one click away during the demo.
    effect(() => {
      const zones = this.store.zones();
      if (zones.length && !untracked(this.zoneId)) this.zoneId.set((zones.find((z) => z.kind === 'STAGE') ?? zones[0]).id);
    });
  }

  private async run(fn: () => Promise<unknown>, ok: string) {
    const fid = this.store.festivalId();
    if (!fid) return;
    this.busy.set(true);
    try { await fn(); this.toast.success(ok); }
    catch (e) { this.toast.error('Simulation action failed', errorMessage(e)); }
    finally { this.busy.set(false); }
  }
  reset() {
    if (!confirm('Reset all demo data for this festival?')) return;
    this.run(() => firstValueFrom(this.api.demoReset(this.store.festivalId()!)), 'Demo reset');
  }
  surge() { this.run(() => firstValueFrom(this.api.demoSurge(this.store.festivalId()!, this.zoneId(), this.density(), this.minutes())), 'Surge started'); }
  clear() { this.run(() => firstValueFrom(this.api.demoClearSurge(this.store.festivalId()!)), 'Surges cleared'); }
}
