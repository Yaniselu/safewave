import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { hostWidth } from './measure';
import { CONTEXT, SERIES, hhmm } from './palette';

export interface DensitySeries { zoneId: string; name: string; points: { at: string; densityPct: number }[]; }

/**
 * Crowd density per zone over time (0–100 %). The `highlight` zones get a categorical hue and an
 * end label; every other zone is drawn as a muted context line. Crosshair tooltip lists all zones.
 */
@Component({
  selector: 'sw-density-lines',
  template: `
    <div class="legend">
      @for (s of colored(); track s.zoneId) { <span><i [style.background]="s.color"></i>{{ s.name }}</span> }
      @if (others() > 0) { <span><i class="ctx"></i>{{ others() }} other zones</span> }
      <span class="th"><i class="dash"></i>Very busy (85%)</span>
    </div>
    <div class="wrap" (mousemove)="move($event)" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" aria-label="Crowd density by zone over time">
        @for (t of [0, 25, 50, 75, 100]; track t) {
          <line class="grid" [attr.x1]="P.l" [attr.x2]="W() - P.r" [attr.y1]="y(t)" [attr.y2]="y(t)" />
          <text class="ax" [attr.x]="P.l - 8" [attr.y]="y(t) + 4" text-anchor="end">{{ t }}%</text>
        }
        <line class="thr" [attr.x1]="P.l" [attr.x2]="W() - P.r" [attr.y1]="y(85)" [attr.y2]="y(85)" />
        @for (t of xTicks(); track t.i) { <text class="ax" [attr.x]="x(t.i)" [attr.y]="H - 8" text-anchor="middle">{{ t.label }}</text> }
        @for (s of context(); track s.zoneId) { <path class="ln" [attr.d]="s.d" [attr.stroke]="ctx" /> }
        @for (s of colored(); track s.zoneId) {
          <path class="ln strong draw" pathLength="1" [attr.d]="s.d" [attr.stroke]="s.color" />
          <text class="end" [attr.x]="s.endX + 8" [attr.y]="s.labelY + 4">{{ s.name }}</text>
        }
        @if (hover() !== null) {
          <line class="cross" [attr.x1]="x(hover()!)" [attr.x2]="x(hover()!)" [attr.y1]="P.t" [attr.y2]="H - P.b" />
          @for (s of colored(); track s.zoneId) {
            @if (s.values[hover()!] != null) { <circle [attr.cx]="x(hover()!)" [attr.cy]="y(s.values[hover()!]!)" r="4.5" [attr.fill]="s.color" class="mk" /> }
          }
        }
      </svg>
      @if (hover() !== null) {
        <div class="tip" [style.left.px]="x(hover()!)" [class.flip]="x(hover()!) > W() * 0.65">
          <b>{{ times()[hover()!] }}</b>
          @for (r of tipRows(); track r.name) { <span [class.dim]="!r.color"><i [style.background]="r.color ?? ctx"></i>{{ r.name }}<em>{{ r.v }}%</em></span> }
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--sw-text-2); margin-bottom: 10px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; } .legend i { width: 14px; height: 3px; border-radius: 2px; }
    .legend i.ctx { background: rgba(220, 222, 226, .35); } .legend i.dash { background: none; border-top: 2px dashed rgba(255,77,109,.6); height: 0; }
    .th { margin-left: auto; }
    .wrap { position: relative; }
    svg { width: 100%; height: 260px; display: block; overflow: visible; }
    .grid { stroke: rgba(220, 222, 226, .1); }
    .thr { stroke: rgba(255,77,109,.55); stroke-dasharray: 5 5; }
    .ax { fill: var(--sw-text-3); font: 11px var(--sw-font-mono); }
    .ln { fill: none; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; animation: sw-fade .8s ease both; }
    .ln.draw { animation: sw-draw 1.6s var(--sw-ease) .1s forwards; }
    .ln.strong { stroke-width: 2; }
    .end { fill: var(--sw-text); font: 600 11.5px var(--sw-font); }
    .cross { stroke: rgba(220, 222, 226, .45); }
    .mk { stroke: #111214; stroke-width: 2; }
    .tip { position: absolute; top: 0; transform: translateX(14px); background: rgba(26, 27, 29, .94); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); border-radius: 14px; padding: 8px 10px; font-size: 12px; pointer-events: none; display: flex; flex-direction: column; gap: 3px; min-width: 170px; box-shadow: 0 10px 30px rgba(0,0,0,.4); z-index: 2; }
    .tip.flip { transform: translateX(calc(-100% - 14px)); }
    .tip span { display: flex; align-items: center; gap: 6px; color: var(--sw-text); } .tip span.dim { color: var(--sw-text-3); }
    .tip i { width: 8px; height: 8px; border-radius: 2px; } .tip em { margin-left: auto; font-style: normal; font-family: var(--sw-font-mono); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DensityLinesComponent {
  readonly series = input.required<DensitySeries[]>();
  readonly highlight = input<string[]>([]);
  readonly hover = signal<number | null>(null);
  readonly ctx = CONTEXT;
  readonly W = hostWidth(); readonly H = 260;
  readonly P = { l: 40, r: 110, t: 10, b: 26 };

  /** Shared time axis: the longest series defines the buckets. */
  readonly times = computed(() => {
    const longest = this.series().reduce<DensitySeries | null>((a, s) => (!a || s.points.length > a.points.length ? s : a), null);
    return (longest?.points ?? []).map((p) => hhmm(p.at));
  });
  private readonly n = computed(() => Math.max(2, this.times().length));
  readonly xTicks = computed(() => {
    const every = Math.max(1, Math.ceil(this.n() / Math.max(3, Math.floor(this.W() / 90))));
    return this.times().map((label, i) => ({ i, label })).filter((t) => t.i % every === 0);
  });

  private build(s: DensitySeries) {
    const off = this.n() - s.points.length; // right-align shorter series
    const values: (number | null)[] = Array.from({ length: this.n() }, (_, i) => (i >= off ? s.points[i - off].densityPct : null));
    const d = values.map((v, i) => (v == null ? '' : `${i === off ? 'M' : 'L'}${this.x(i).toFixed(1)},${this.y(v).toFixed(1)}`)).join('');
    const last = s.points.at(-1)?.densityPct ?? 0;
    return { zoneId: s.zoneId, name: s.name, d, values, endX: this.x(this.n() - 1), endY: this.y(last) };
  }

  readonly colored = computed(() => {
    const hl = this.highlight();
    const rows = this.series().filter((s) => hl.includes(s.zoneId)).map((s) => ({ ...this.build(s), color: SERIES[hl.indexOf(s.zoneId) % SERIES.length] }));
    // Nudge end labels apart (min 14 px) so they never collide.
    const sorted = [...rows].sort((a, b) => a.endY - b.endY);
    let prev = -Infinity;
    const labelY = new Map<string, number>();
    for (const r of sorted) { const y = Math.max(r.endY, prev + 14); labelY.set(r.zoneId, y); prev = y; }
    return rows.map((r) => ({ ...r, labelY: labelY.get(r.zoneId)! }));
  });
  readonly context = computed(() => this.series().filter((s) => !this.highlight().includes(s.zoneId)).map((s) => this.build(s)));
  readonly others = computed(() => this.context().length);
  readonly tipRows = computed(() => {
    const i = this.hover();
    if (i === null) return [];
    const hl = this.colored().map((s) => ({ name: s.name, v: s.values[i], color: s.color as string | null }));
    const rest = this.context().map((s) => ({ name: s.name, v: s.values[i], color: null as string | null }));
    return [...hl, ...rest].filter((r) => r.v != null).sort((a, b) => (b.v ?? 0) - (a.v ?? 0)).slice(0, 8);
  });

  x(i: number) { return this.P.l + (i / (this.n() - 1)) * (this.W() - this.P.l - this.P.r); }
  y(v: number) { return this.H - this.P.b - (Math.min(100, Math.max(0, v)) / 100) * (this.H - this.P.t - this.P.b); }

  move(ev: MouseEvent) {
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const i = Math.round(((px - this.P.l) / (this.W() - this.P.l - this.P.r)) * (this.n() - 1));
    this.hover.set(i >= 0 && i < this.n() ? i : null);
  }
}
