import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { hostWidth } from './measure';
import { hhmm, smoothPath, svgId } from './palette';
/** One zone's crowd density over time. */
export interface DensitySeries { zoneId: string; name: string; points: { at: string; densityPct: number }[]; }

/**
 * "Crowd pulse": one lime line (a chosen zone, or the capacity-weighted festival average) over
 * faint context lines for every zone. A marker, a value bubble and a time pill follow the pointer
 * and rest on the latest sample.
 */
@Component({
  selector: 'sw-pulse-chart',
  template: `
    <div class="wrap" (mousemove)="move($event)" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" [attr.aria-label]="label()">
        <defs>
          <filter [attr.id]="glow" x="-10%" y="-40%" width="120%" height="180%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        @for (t of yTicks(); track t) { <text class="ax" [attr.x]="0" [attr.y]="y(t) + 4">{{ t }}</text> }
        @for (c of context(); track c.id) { <path class="ctx" [attr.d]="c.d" /> }
        @if (focus(); as f) { <line class="mark" [attr.x1]="f.x" [attr.x2]="f.x" [attr.y1]="P.t - 8" [attr.y2]="H - P.b + 4" /> }
        <path class="main draw" pathLength="1" [attr.d]="main().d" [attr.filter]="'url(#' + glow + ')'" />
        @if (focus(); as f) { <circle class="pt" [attr.cx]="f.x" [attr.cy]="f.y" r="6" /> }
      </svg>
      @if (focus(); as f) {
        <span class="bubble" [class.flip-l]="f.x < 50" [class.flip-r]="f.x > W() - 50" [style.left.px]="f.x" [style.top.px]="f.y - 42">
          {{ f.value }}%@if (f.delta !== null) { <small>{{ f.delta >= 0 ? '+' : '' }}{{ f.delta }}</small> }
        </span>
        <span class="when" [class.flip-l]="f.x < 40" [class.flip-r]="f.x > W() - 40" [style.left.px]="f.x">{{ f.label }}</span>
      } @else if (!main().values.length) {
        <span class="none">Collecting crowd history…</span>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .wrap { position: relative; }
    svg { width: 100%; display: block; overflow: visible; }
    .ax { fill: var(--sw-text-3); font: 500 11px var(--sw-font); font-variant-numeric: tabular-nums; }
    .ctx { fill: none; stroke: rgba(243, 244, 239, .16); stroke-width: 1.3; }
    .main { fill: none; stroke: var(--sw-lime); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    .mark { stroke: rgba(243, 244, 239, .35); stroke-width: 1; stroke-dasharray: 3 4; }
    .pt { fill: #111214; stroke: var(--sw-text); stroke-width: 2.5; }
    .bubble { position: absolute; transform: translateX(-50%); padding: 5px 10px; border-radius: 10px; white-space: nowrap; pointer-events: none;
      background: rgba(30, 31, 34, .88); border: 1px solid var(--sw-line-strong); color: var(--sw-text); font: 600 12px var(--sw-font); font-variant-numeric: tabular-nums; }
    .bubble small { margin-left: 6px; font-weight: 500; color: var(--sw-lime); }
    .when { position: absolute; bottom: 0; transform: translateX(-50%); padding: 3px 10px; border-radius: 8px; white-space: nowrap; pointer-events: none;
      background: rgba(30, 31, 34, .7); border: 1px solid var(--sw-line); color: var(--sw-text-2); font: 500 11px var(--sw-font); }
    .flip-l { transform: none; } .flip-r { transform: translateX(-100%); }
    .none { position: absolute; inset: 0; display: grid; place-items: center; color: var(--sw-text-3); font-size: 13px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PulseChartComponent {
  readonly series = input.required<DensitySeries[]>();
  /** Zone drawn in lime; null = capacity-weighted festival average. */
  readonly highlight = input<string | null>(null);
  /** zoneId → capacity, used for the weighted average. */
  readonly weights = input<Record<string, number>>({});
  readonly height = input(190);

  readonly hover = signal<number | null>(null);
  readonly glow = svgId('pulse-glow');
  readonly W = hostWidth(420);
  get H() { return this.height(); }
  readonly P = { l: 30, r: 8, t: 34, b: 30 };

  private readonly n = computed(() => Math.max(2, ...this.series().map((s) => s.points.length)));
  readonly times = computed(() => {
    const longest = this.series().reduce<DensitySeries | null>((a, s) => (!a || s.points.length > a.points.length ? s : a), null);
    return (longest?.points ?? []).map((p) => hhmm(p.at));
  });

  /** Every series right-aligned onto the shared axis. */
  private readonly aligned = computed(() => this.series().map((s) => {
    const off = this.n() - s.points.length;
    return { id: s.zoneId, values: Array.from({ length: this.n() }, (_, i) => (i >= off ? s.points[i - off].densityPct : null)) };
  }));

  private readonly mainValues = computed<(number | null)[]>(() => {
    const hl = this.highlight();
    const rows = this.aligned();
    if (hl) return rows.find((r) => r.id === hl)?.values ?? [];
    if (!rows.length) return [];
    const w = this.weights();
    return Array.from({ length: this.n() }, (_, i) => {
      let sum = 0, cap = 0;
      for (const r of rows) { const v = r.values[i]; if (v == null) continue; const c = w[r.id] ?? 1; sum += v * c; cap += c; }
      return cap ? Math.round((sum / cap) * 10) / 10 : null;
    });
  });

  private readonly domain = computed(() => {
    const all = this.aligned().flatMap((r) => r.values).concat(this.mainValues()).filter((v): v is number => v != null);
    if (!all.length) return { lo: 0, hi: 100 };
    const lo = Math.max(0, Math.floor((Math.min(...all) - 6) / 10) * 10);
    const hi = Math.min(100, Math.ceil((Math.max(...all) + 6) / 10) * 10);
    return { lo, hi: hi - lo < 20 ? Math.min(100, lo + 20) : hi };
  });
  readonly yTicks = computed(() => { const { lo, hi } = this.domain(); return [0, 1, 2, 3, 4].map((k) => Math.round(lo + ((hi - lo) / 4) * k)); });

  x(i: number) { return this.P.l + 12 + (i / (this.n() - 1)) * (this.W() - this.P.l - 12 - this.P.r); }
  y(v: number) { const { lo, hi } = this.domain(); return this.H - this.P.b - ((v - lo) / (hi - lo || 1)) * (this.H - this.P.t - this.P.b); }

  private path(values: (number | null)[]) {
    return smoothPath(values.map((v, i) => (v == null ? null : [this.x(i), this.y(v)] as [number, number])).filter((p): p is [number, number] => !!p));
  }

  readonly context = computed(() => {
    const hl = this.highlight();
    return this.aligned().filter((r) => r.id !== hl).map((r) => ({ id: r.id, d: this.path(r.values) }));
  });
  readonly main = computed(() => { const v = this.mainValues(); return { values: v.filter((x) => x != null), d: this.path(v) }; });

  readonly focus = computed(() => {
    const v = this.mainValues();
    if (!v.some((x) => x != null)) return null;
    let i = this.hover() ?? v.length - 1;
    while (i > 0 && v[i] == null) i--;
    const val = v[i];
    if (val == null) return null;
    let p = i - 1;
    while (p >= 0 && v[p] == null) p--;
    const delta = p >= 0 ? Math.round((val - v[p]!) * 10) / 10 : null;
    return { x: this.x(i), y: this.y(val), value: Math.round(val), delta, label: this.times()[i] ?? '' };
  });

  readonly label = computed(() => `Crowd density over time${this.highlight() ? '' : ', festival average'}`);

  move(ev: MouseEvent) {
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const i = Math.round(((px - this.P.l - 12) / (this.W() - this.P.l - 12 - this.P.r)) * (this.n() - 1));
    this.hover.set(Math.max(0, Math.min(this.n() - 1, i)));
  }
}
