import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Bucket } from '@sw/shared';
import { hostWidth } from './measure';
import { hhmm } from './palette';

/**
 * Incoming signals per time slot: one column per slot, help requests (coral) at the bottom and
 * participant reports (lime) on top, so the column height is everything the control room received.
 * Whole-number axis, the busiest slot called out in words above the chart.
 */
@Component({
  selector: 'sw-activity-chart',
  template: `
    @if (busiest(); as b) {
      <p class="sum">Busiest: <b>{{ b.label }}</b> with {{ b.total }} signal{{ b.total === 1 ? '' : 's' }}
        ({{ b.reports }} report{{ b.reports === 1 ? '' : 's' }}, {{ b.help }} help) · each column = {{ slot() }}</p>
    } @else {
      <p class="sum">No reports or help requests in this period.</p>
    }
    <div class="wrap" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" [attr.aria-label]="'Reports and help requests per ' + slot()">
        @for (t of yTicks(); track t) {
          <line class="grid" [attr.x1]="P.l" [attr.x2]="W() - P.r" [attr.y1]="y(t)" [attr.y2]="y(t)" />
          <text class="ax" [attr.x]="P.l - 8" [attr.y]="y(t) + 4" text-anchor="end">{{ t }}</text>
        }
        @for (c of cols(); track c.i) {
          <g (mouseenter)="hover.set(c.i)">
            <rect class="hit" [attr.x]="c.x - c.gap / 2" [attr.width]="c.w + c.gap" [attr.y]="P.t" [attr.height]="H - P.t - P.b" />
            @if (c.help) { <rect class="h" [attr.x]="c.x" [attr.width]="c.w" [attr.y]="y(c.help)" [attr.height]="y(0) - y(c.help)" rx="2" /> }
            @if (c.reports) { <rect class="r" [attr.x]="c.x" [attr.width]="c.w" [attr.y]="y(c.total)" [attr.height]="y(c.help) - y(c.total) - (c.help ? 2 : 0)" rx="2" /> }
            @if (hover() === c.i) { <rect class="ring" [attr.x]="c.x - 2" [attr.width]="c.w + 4" [attr.y]="y(c.total) - 2" [attr.height]="y(0) - y(c.total) + 2" rx="3" /> }
          </g>
        }
        @for (t of xTicks(); track t.i) {
          <text class="ax" [attr.x]="t.x" [attr.y]="H - 6" text-anchor="middle">{{ t.label }}</text>
        }
      </svg>
      @if (focus(); as f) {
        <div class="tip" [class.flip-l]="f.x < 80" [class.flip-r]="f.x > W() - 80" [style.left.px]="f.x" [style.top.px]="f.y - 54">
          <b>{{ f.total }}</b> signal{{ f.total === 1 ? '' : 's' }} · {{ f.label }}
          <small>{{ f.reports }} report{{ f.reports === 1 ? '' : 's' }} · {{ f.help }} help</small>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .sum { margin: 0 0 10px; font-size: 13px; color: var(--sw-text-2); } .sum b { color: var(--sw-text); }
    .wrap { position: relative; }
    svg { width: 100%; display: block; overflow: visible; }
    .grid { stroke: rgba(243, 244, 239, .07); }
    .ax { fill: var(--sw-text-3); font: 500 11px var(--sw-font); font-variant-numeric: tabular-nums; }
    .hit { fill: transparent; }
    .r { fill: var(--sw-lime); }
    .h { fill: var(--sw-coral); }
    .ring { fill: none; stroke: rgba(243, 244, 239, .55); stroke-width: 1.2; }
    .tip { position: absolute; transform: translateX(-50%); pointer-events: none; white-space: nowrap; z-index: 2;
      display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 6px 12px; border-radius: 12px;
      background: var(--sw-pill); color: var(--sw-pill-ink); font-size: 12px; box-shadow: 0 10px 24px -10px rgba(0,0,0,.7); }
    .tip b { font-size: 14px; font-weight: 650; }
    .tip small { font-size: 11px; color: #4a4c52; }
    .flip-l { transform: none; } .flip-r { transform: translateX(-100%); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivityChartComponent {
  readonly reports = input.required<Bucket[]>();
  readonly help = input.required<Bucket[]>();
  readonly height = input(220);

  readonly hover = signal<number | null>(null);
  readonly W = hostWidth(640);
  get H() { return this.height(); }
  readonly P = { l: 30, r: 6, t: 8, b: 24 };

  private readonly rows = computed(() => {
    const sum = (b: Bucket | undefined) => (b ? Object.values(b.counts).reduce((a, c) => a + c, 0) : 0);
    const help = this.help();
    return this.reports().map((b, i) => {
      const r = sum(b), h = sum(help[i]);
      return { at: b.at, reports: r, help: h, total: r + h };
    });
  });

  /** Whole-number ticks: 1, 2 or 5 × 10ⁿ apart, top tick at or above the busiest column. */
  private readonly scale = computed(() => {
    const max = Math.max(1, ...this.rows().map((r) => r.total));
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
    const step = Math.max(1, [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p);
    return { step, top: Math.ceil(max / step) * step };
  });
  readonly yTicks = computed(() => { const { step, top } = this.scale(); return Array.from({ length: top / step + 1 }, (_, i) => i * step); });

  y(v: number) { return this.H - this.P.b - (v / this.scale().top) * (this.H - this.P.t - this.P.b); }

  readonly cols = computed(() => {
    const rows = this.rows();
    const span = (this.W() - this.P.l - this.P.r - 6) / Math.max(1, rows.length);
    const gap = Math.max(2, Math.min(8, span * 0.3));
    return rows.map((r, i) => ({ ...r, i, x: this.P.l + 6 + i * span + gap / 2, w: Math.max(2, span - gap), gap }));
  });

  readonly xTicks = computed(() => {
    const cols = this.cols();
    const every = Math.max(1, Math.ceil(cols.length / Math.max(3, Math.floor(this.W() / 70))));
    return cols.filter((c) => c.i % every === 0).map((c) => ({ i: c.i, x: c.x + c.w / 2, label: hhmm(c.at) }));
  });

  readonly slot = computed(() => {
    const r = this.rows();
    if (r.length < 2) return 'slot';
    const min = Math.round((Date.parse(r[1].at) - Date.parse(r[0].at)) / 60_000);
    return min >= 60 ? `${Math.round(min / 60)} h` : `${min} min`;
  });

  readonly busiest = computed(() => {
    const r = this.rows();
    if (!r.some((x) => x.total)) return null;
    const b = r.reduce((a, c) => (c.total > a.total ? c : a));
    return { ...b, label: hhmm(b.at) };
  });

  readonly focus = computed(() => {
    const i = this.hover();
    const c = i === null ? null : this.cols()[i];
    if (!c) return null;
    return { x: c.x + c.w / 2, y: this.y(c.total), total: c.total, reports: c.reports, help: c.help, label: hhmm(c.at) };
  });
}
