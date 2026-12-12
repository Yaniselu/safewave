import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Bucket } from '@sw/shared';
import { hostWidth } from './measure';
import { hhmm, niceMax, smoothPath, svgId, ticks } from './palette';

/**
 * Incoming signals per time bucket, stacked: help requests at the bottom (coral), participant
 * reports on top as a lime hatched band, so the upper edge is the total the control room received.
 */
@Component({
  selector: 'sw-activity-chart',
  template: `
    <div class="wrap" (mousemove)="move($event)" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" aria-label="Reports and help requests over time">
        <defs>
          <pattern [attr.id]="hatch" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="rotate(45)">
            <rect width="7" height="16" fill="#d6f33c" />
          </pattern>
        </defs>
        @for (t of yTicks(); track t) {
          <text class="ax" x="0" [attr.y]="y(t) + 4">{{ t }}</text>
        }
        <path class="help-area" [attr.d]="geo().helpArea" />
        <path class="band" [attr.d]="geo().band" [attr.fill]="'url(#' + hatch + ')'" />
        <path class="ln total draw" pathLength="1" [attr.d]="geo().totalLine" />
        <path class="ln help draw" pathLength="1" [attr.d]="geo().helpLine" />
        @for (p of geo().pts; track p.i) {
          @if (p.show) {
            <circle class="dt" [attr.cx]="p.x" [attr.cy]="p.yt" r="4.5" />
            <circle class="dh" [attr.cx]="p.x" [attr.cy]="p.yh" r="3.5" />
          }
        }
        @for (t of xTicks(); track t.i) { <text class="ax" [attr.x]="x(t.i)" [attr.y]="H - 6" text-anchor="middle">{{ t.label }}</text> }
        @if (focus(); as f) {
          <line class="cross" [attr.x1]="f.x" [attr.x2]="f.x" [attr.y1]="P.t" [attr.y2]="H - P.b" />
          <circle class="fo" [attr.cx]="f.x" [attr.cy]="f.yt" r="6" />
        }
      </svg>
      @if (focus(); as f) {
        <div class="tip" [class.flip-l]="f.x < 70" [class.flip-r]="f.x > W() - 70" [style.left.px]="f.x" [style.top.px]="f.yt - 48">
          <b>{{ f.total }}</b> signal{{ f.total === 1 ? '' : 's' }}
          <small>{{ f.reports }} reports · {{ f.help }} help · {{ f.label }}</small>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .wrap { position: relative; }
    svg { width: 100%; display: block; overflow: visible; }
    .ax { fill: var(--sw-text-3); font: 500 11px var(--sw-font); font-variant-numeric: tabular-nums; }
    .band { opacity: .9; }
    .help-area { fill: rgba(238, 138, 138, .12); animation: sw-fade 1.2s ease .3s both; }
    .band { animation: sw-fade 1s ease both; }
    .ln { fill: none; stroke-width: 1.4; }
    .ln.total { stroke: rgba(243, 244, 239, .45); }
    .ln.help { stroke: rgba(238, 138, 138, .7); }
    .dt { fill: var(--sw-lime); stroke: #151a02; stroke-width: 1.5; }
    .dh { fill: var(--sw-coral); stroke: #1b0d0d; stroke-width: 1.5; }
    .cross { stroke: rgba(243, 244, 239, .3); stroke-dasharray: 3 4; }
    .fo { fill: var(--sw-lime); stroke: #fff; stroke-width: 2.5; }
    .tip { position: absolute; transform: translateX(-50%); pointer-events: none; white-space: nowrap; z-index: 2;
      display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 6px 12px; border-radius: 12px;
      background: var(--sw-pill); color: var(--sw-pill-ink); font-size: 12px; box-shadow: 0 10px 24px -10px rgba(0,0,0,.7); }
    .tip b { font-size: 15px; font-weight: 650; }
    .tip small { font-size: 10.5px; color: #4a4c52; }
    .flip-l { transform: none; } .flip-r { transform: translateX(-100%); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivityChartComponent {
  readonly reports = input.required<Bucket[]>();
  readonly help = input.required<Bucket[]>();
  readonly height = input(230);

  readonly hover = signal<number | null>(null);
  readonly hatch = svgId('hatch');
  readonly W = hostWidth(640);
  get H() { return this.height(); }
  readonly P = { l: 34, r: 10, t: 40, b: 28 };

  private readonly rows = computed(() => {
    const sum = (b: Bucket | undefined) => (b ? Object.values(b.counts).reduce((a, c) => a + c, 0) : 0);
    const help = this.help();
    return this.reports().map((b, i) => {
      const r = sum(b), h = sum(help[i]);
      return { at: b.at, reports: r, help: h, total: r + h };
    });
  });
  private readonly n = computed(() => Math.max(2, this.rows().length));
  private readonly max = computed(() => niceMax(Math.max(4, ...this.rows().map((r) => r.total))));
  readonly yTicks = computed(() => ticks(this.max(), 4));
  readonly xTicks = computed(() => {
    const every = Math.max(1, Math.ceil(this.n() / Math.max(3, Math.floor(this.W() / 70))));
    return this.rows().map((r, i) => ({ i, label: hhmm(r.at) })).filter((t) => t.i % every === 0);
  });

  x(i: number) { return this.P.l + 10 + (i / (this.n() - 1)) * (this.W() - this.P.l - 10 - this.P.r); }
  y(v: number) { return this.H - this.P.b - (v / this.max()) * (this.H - this.P.t - this.P.b); }

  readonly geo = computed(() => {
    const rows = this.rows();
    const top = rows.map((r, i) => [this.x(i), this.y(r.total)] as [number, number]);
    const low = rows.map((r, i) => [this.x(i), this.y(r.help)] as [number, number]);
    const base = this.y(0);
    const totalLine = smoothPath(top);
    const helpLine = smoothPath(low);
    // Band = area between the total line and the help line: walk the top forwards, the bottom back.
    const lowBack = smoothPath([...low].reverse()).replace(/^M/, 'L');
    const band = top.length ? `${totalLine}${lowBack}Z` : '';
    const helpArea = low.length ? `${helpLine}L${low.at(-1)![0].toFixed(1)},${base}L${low[0][0].toFixed(1)},${base}Z` : '';
    const every = Math.max(1, Math.ceil(rows.length / 12));
    const pts = rows.map((r, i) => ({ i, x: this.x(i), yt: this.y(r.total), yh: this.y(r.help), show: i % every === 0 || i === rows.length - 1 }));
    return { totalLine, helpLine, band, helpArea, pts };
  });

  /** Pointer bucket, or the busiest bucket when the pointer is elsewhere. */
  readonly focus = computed(() => {
    const rows = this.rows();
    if (!rows.length) return null;
    let i = this.hover();
    if (i === null) i = rows.reduce((best, r, k) => (r.total >= rows[best].total ? k : best), 0);
    const r = rows[i];
    if (!r || (this.hover() === null && r.total === 0)) return null;
    return { x: this.x(i), yt: this.y(r.total), total: r.total, reports: r.reports, help: r.help, label: hhmm(r.at) };
  });

  move(ev: MouseEvent) {
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const i = Math.round(((px - this.P.l - 10) / (this.W() - this.P.l - 10 - this.P.r)) * (this.n() - 1));
    this.hover.set(Math.max(0, Math.min(this.rows().length - 1, i)));
  }
}
