import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { hostWidth } from './measure';
import { CATEGORY_COLOR, CATEGORY_ORDER, CATEGORY_SHORT, hhmm, niceMax, ticks } from './palette';

export interface StackBucket { at: string; counts: Record<string, number>; }

/** Reports per time bucket, stacked by category. Hover a column for exact values. */
@Component({
  selector: 'sw-stacked-bars',
  template: `
    <div class="legend" role="list">
      @for (k of keys(); track k) { <span role="listitem"><i [style.background]="color(k)"></i>{{ label(k) }}</span> }
    </div>
    <div class="wrap" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" [attr.aria-label]="ariaLabel()">
        @for (t of yTicks(); track t) {
          <line class="grid" [attr.x1]="P.l" [attr.x2]="W() - P.r" [attr.y1]="y(t)" [attr.y2]="y(t)" />
          <text class="ax" [attr.x]="P.l - 8" [attr.y]="y(t) + 4" text-anchor="end">{{ t }}</text>
        }
        @for (c of columns(); track c.at; let i = $index) {
          <g>
            @for (s of c.segs; track s.key) {
              <path [attr.d]="s.d" [attr.fill]="color(s.key)" [attr.opacity]="hover() === null || hover() === i ? 1 : 0.45" />
            }
            <rect class="hit" [attr.x]="c.x - step() / 2" [attr.y]="P.t" [attr.width]="step()" [attr.height]="H - P.t - P.b" (mouseenter)="hover.set(i)" />
            @if (i % labelEvery() === 0) { <text class="ax" [attr.x]="c.x" [attr.y]="H - 8" text-anchor="middle">{{ c.label }}</text> }
          </g>
        }
        <line class="base" [attr.x1]="P.l" [attr.x2]="W() - P.r" [attr.y1]="H - P.b" [attr.y2]="H - P.b" />
      </svg>
      @if (hover() !== null && columns()[hover()!]; as c) {
        <div class="tip" [style.left.%]="(c.x / W()) * 100" [class.flip]="c.x > W() * 0.7">
          <b>{{ c.label }} · {{ c.total }} total</b>
          @for (k of keys(); track k) { @if (c.counts[k]) { <span><i [style.background]="color(k)"></i>{{ label(k) }}<em>{{ c.counts[k] }}</em></span> } }
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    svg g.bars path, svg path[fill] { transform-box: fill-box; transform-origin: bottom; animation: bar-up .7s var(--sw-ease) both; }
    @keyframes bar-up { from { transform: scaleY(0); opacity: 0; } to { transform: none; opacity: 1; } }
    .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--sw-text-2); margin-bottom: 10px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; } .legend i { width: 10px; height: 10px; border-radius: 3px; }
    .wrap { position: relative; }
    svg { width: 100%; height: 240px; display: block; overflow: visible; }
    .grid { stroke: rgba(220, 222, 226, .1); stroke-width: 1; vector-effect: non-scaling-stroke; }
    .base { stroke: rgba(220, 222, 226, .3); stroke-width: 1; vector-effect: non-scaling-stroke; }
    .ax { fill: var(--sw-text-3); font: 11px var(--sw-font-mono); }
    .hit { fill: transparent; cursor: crosshair; }
    .tip { position: absolute; top: 0; transform: translateX(12px); background: rgba(26, 27, 29, .94); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); border-radius: 14px; padding: 8px 10px; font-size: 12px; pointer-events: none; display: flex; flex-direction: column; gap: 3px; min-width: 150px; box-shadow: 0 10px 30px rgba(0,0,0,.4); z-index: 2; }
    .tip.flip { transform: translateX(calc(-100% - 12px)); }
    .tip span { display: flex; align-items: center; gap: 6px; color: var(--sw-text-2); } .tip i { width: 8px; height: 8px; border-radius: 2px; }
    .tip em { margin-left: auto; font-style: normal; font-family: var(--sw-font-mono); color: var(--sw-text); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StackedBarsComponent {
  readonly buckets = input.required<StackBucket[]>();
  readonly order = input<readonly string[]>(CATEGORY_ORDER);
  readonly labels = input<Record<string, string>>(CATEGORY_SHORT);
  readonly colors = input<Record<string, string>>(CATEGORY_COLOR);
  readonly hover = signal<number | null>(null);
  readonly W = hostWidth(); readonly H = 240;
  readonly P = { l: 34, r: 8, t: 10, b: 26 };

  readonly keys = computed(() => this.order().filter((k) => this.buckets().some((b) => (b.counts[k] ?? 0) > 0)));
  readonly max = computed(() => niceMax(Math.max(1, ...this.buckets().map((b) => Object.values(b.counts).reduce((a, c) => a + c, 0)))));
  readonly yTicks = computed(() => ticks(this.max(), this.max() <= 5 ? this.max() : 4).filter((t) => Number.isInteger(t)));
  readonly step = computed(() => (this.W() - this.P.l - this.P.r) / Math.max(1, this.buckets().length));
  readonly labelEvery = computed(() => Math.max(1, Math.ceil(this.buckets().length / Math.max(3, Math.floor(this.W() / 70)))));
  readonly ariaLabel = computed(() => `Reports over time, ${this.buckets().reduce((a, b) => a + Object.values(b.counts).reduce((x, y) => x + y, 0), 0)} in total`);

  readonly columns = computed(() => {
    const bw = Math.max(3, Math.min(28, this.step() * 0.62));
    const bs = this.buckets();
    const multiDay = bs.length > 1 && Date.parse(bs[bs.length - 1].at) - Date.parse(bs[0].at) > 24 * 3600_000;
    return bs.map((b, i) => {
      const x = this.P.l + this.step() * (i + 0.5);
      let acc = 0;
      const present = this.keys().filter((k) => (b.counts[k] ?? 0) > 0);
      const segs = present.map((k, si) => {
        const v = b.counts[k];
        const y0 = this.y(acc), y1 = this.y(acc + v);
        acc += v;
        // 2 px surface gap between stacked segments; only the top segment gets rounded data-end corners.
        const top = si === present.length - 1;
        const h = Math.max(0, y0 - y1 - (si > 0 ? 2 : 0));
        return { key: k, d: this.rectPath(x - bw / 2, y0 - (si > 0 ? 2 : 0) - h, bw, h, top ? Math.min(4, h, bw / 2) : 0) };
      });
      const total = Object.values(b.counts).reduce((a, c) => a + c, 0);
      return { at: b.at, x, segs, total, counts: b.counts, label: multiDay ? new Date(b.at).toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + hhmm(b.at) : hhmm(b.at) };
    });
  });

  y(v: number) { return this.H - this.P.b - (v / this.max()) * (this.H - this.P.t - this.P.b); }
  color(k: string) { return this.colors()[k] ?? '#6b7a98'; }
  label(k: string) { return this.labels()[k] ?? k; }

  private rectPath(x: number, y: number, w: number, h: number, r: number) {
    if (h <= 0) return '';
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
}
