import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ZoneRow, compact } from '@sw/shared';
import { CROWD_BANDS, crowdBand } from './palette';

/**
 * "How full is each zone right now?" One row per zone, fullest first: a bar on the 0–100 % scale
 * coloured by crowd level, the people estimate and the direction it is moving. Click a row to
 * focus the zone on the rest of the dashboard.
 */
@Component({
  selector: 'sw-zone-bars',
  template: `
    <div class="legend" aria-hidden="true">
      @for (b of bandsLow; track b.key) { <span><i [style.background]="b.color"></i>{{ b.label }}</span> }
    </div>
    <ol class="rows">
      @for (z of shown(); track z.zoneId) {
        <li>
          <button [class.sel]="z.zoneId === selected()" (click)="pick.emit(z.zoneId)"
                  [attr.aria-label]="z.name + ': ' + z.densityPct + '% full, ' + levelOf(z.densityPct) + ', about ' + z.peopleEstimate + ' people'">
            <span class="nm">{{ z.name }}</span>
            <span class="track"><i [style.width.%]="z.densityPct" [style.background]="colorOf(z.densityPct)"></i><em class="cap"></em></span>
            <b class="pct" [style.color]="colorOf(z.densityPct)">{{ z.densityPct }}%</b>
            <span class="tr" [class.up]="z.trend > 1" [class.down]="z.trend < -1" [title]="trendText(z.trend)">{{ z.trend > 1 ? '↑' : z.trend < -1 ? '↓' : '→' }}</span>
            <small class="ppl">{{ compact(z.peopleEstimate) }}</small>
          </button>
        </li>
      }
    </ol>
    @if (zones().length > limit) {
      <button class="more" (click)="all.set(!all())">{{ all() ? 'Show fewer' : 'Show all ' + zones().length + ' zones' }}</button>
    }
    <p class="foot">Bar = how full the zone is · arrow = change in the last 5 min · number = people now</p>
  `,
  styles: [`
    :host { display: block; }
    .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--sw-text-2); margin-bottom: 10px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; } .legend i { width: 10px; height: 10px; border-radius: 3px; }
    .rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    .rows button { width: 100%; display: grid; grid-template-columns: minmax(90px, 1.1fr) 2fr 44px 16px 44px; gap: 10px; align-items: center;
      padding: 6px 8px; border-radius: 10px; background: none; border: 1px solid transparent; color: var(--sw-text); cursor: pointer; text-align: left; }
    .rows button:hover { background: var(--sw-surface-2); }
    .rows button.sel { background: var(--sw-surface-2); border-color: var(--sw-line-strong); }
    .nm { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .track { position: relative; height: 10px; border-radius: 99px; background: rgba(243, 244, 239, .07); overflow: hidden; }
    .track i { position: absolute; inset: 0 auto 0 0; border-radius: 99px; transition: width .6s ease; }
    .track .cap { position: absolute; left: 85%; top: -2px; bottom: -2px; width: 1px; background: rgba(243, 244, 239, .35); }
    .pct { font: 650 13px var(--sw-font); text-align: right; font-variant-numeric: tabular-nums; }
    .tr { font-size: 13px; color: var(--sw-text-3); text-align: center; } .tr.up { color: #ff8a3d; } .tr.down { color: #2fe09b; }
    .ppl { font-size: 12px; color: var(--sw-text-3); text-align: right; font-variant-numeric: tabular-nums; }
    .more { margin-top: 6px; background: none; border: 0; color: var(--sw-text-2); font-size: 12.5px; cursor: pointer; padding: 4px 8px; }
    .more:hover { color: var(--sw-text); }
    .foot { margin: 8px 0 0; font-size: 11.5px; color: var(--sw-text-3); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ZoneBarsComponent {
  readonly zones = input.required<ZoneRow[]>();
  readonly selected = input<string | null>(null);
  readonly pick = output<string>();
  readonly all = signal(false);
  readonly limit = 8;
  readonly bandsLow = [...CROWD_BANDS].reverse();
  readonly compact = compact;

  readonly shown = computed(() => {
    const z = [...this.zones()].sort((a, b) => b.densityPct - a.densityPct);
    if (this.all()) return z;
    const top = z.slice(0, this.limit);
    // Keep the selected zone visible even if it is not in the top rows.
    const sel = z.find((r) => r.zoneId === this.selected());
    return sel && !top.includes(sel) ? [...top, sel] : top;
  });

  colorOf(p: number) { return crowdBand(p).color; }
  levelOf(p: number) { return crowdBand(p).label; }
  trendText(t: number) { return t > 1 ? `Filling up: +${t} pts in 5 min` : t < -1 ? `Emptying: ${t} pts in 5 min` : 'Steady'; }
}
