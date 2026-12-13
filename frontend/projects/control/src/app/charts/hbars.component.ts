import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { niceMax } from './palette';

export interface HBarRow { key: string; label: string; value: number | null; note?: string; }

/** Single-series horizontal bars with the value printed at the end of each bar. */
@Component({
  selector: 'sw-hbars',
  template: `
    <div class="rows" role="list">
      @for (r of rows(); track r.key) {
        <div class="row" role="listitem" (mouseenter)="hover.set(r.key)" (mouseleave)="hover.set(null)" [class.dim]="hover() && hover() !== r.key">
          <span class="lbl" [title]="r.label">{{ r.label }}</span>
          <span class="track">
            @if (r.value != null) { <i [style.width.%]="(r.value / max()) * 100" [style.background]="color()"></i> }
          </span>
          <span class="val mono">{{ r.value != null ? r.value + unit() : '—' }}</span>
          @if (hover() === r.key && r.note) { <span class="tip">{{ r.note }}</span> }
        </div>
      } @empty { <p class="empty">No data in this period.</p> }
    </div>
  `,
  styles: [`
    .rows { display: flex; flex-direction: column; gap: 8px; }
    .row { display: grid; grid-template-columns: minmax(110px, 40%) 1fr 64px; gap: 10px; align-items: center; position: relative; font-size: 13px; transition: opacity .15s; }
    .row.dim { opacity: .55; }
    .lbl { color: var(--sw-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .track { height: 14px; position: relative; }
    .track i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 0 4px 4px 0; min-width: 2px; }
    .val { text-align: right; color: var(--sw-text); font-size: 12.5px; }
    .tip { position: absolute; right: 70px; top: -30px; background: rgba(26, 27, 29, .94); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); border-radius: 12px; padding: 5px 8px; font-size: 12px; white-space: nowrap; z-index: 2; pointer-events: none; }
    .empty { color: var(--sw-text-3); font-size: 13px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HBarsComponent {
  readonly data = input.required<HBarRow[]>();
  readonly color = input('#338ced');
  readonly unit = input('');
  readonly hover = signal<string | null>(null);
  readonly rows = computed(() => this.data());
  readonly max = computed(() => niceMax(Math.max(1, ...this.data().map((r) => r.value ?? 0))));
}
