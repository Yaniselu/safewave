import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { hostWidth } from './measure';
import { CROWD_BANDS, crowdBand, hhmm, smoothPath } from './palette';

/** One zone's crowd density over time. */
export interface DensitySeries { zoneId: string; name: string; points: { at: string; densityPct: number }[]; }

/**
 * "How full is it, and where is it heading?" A plain-language answer on top (level now, change in
 * the last 30 min, highest in the window), then one line over the four crowd bands used on the
 * live map, so the reader sees at once whether the line sits in Free, Busy, Crowded or Very busy.
 * The line is the capacity-weighted festival average, or one zone when it is selected.
 */
@Component({
  selector: 'sw-pulse-chart',
  template: `
    @if (now(); as n) {
      <div class="sum">
        <b class="val" [style.color]="n.color">{{ n.value }}%</b>
        <span class="lvl" [style.--c]="n.color">{{ n.level }}</span>
        <span class="chg" [class.up]="(n.change ?? 0) > 0" [class.down]="(n.change ?? 0) < 0">
          @if (n.change === null) { just started }
          @else if (n.change === 0) { steady in the last {{ n.since }} }
          @else { {{ n.change > 0 ? 'up' : 'down' }} {{ abs(n.change) }} pts in the last {{ n.since }} }
        </span>
        @if (peak(); as p) { <span class="pk">highest {{ p.value }}% at {{ p.label }}</span> }
      </div>
    }
    <div class="wrap" (mousemove)="move($event)" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" [attr.aria-label]="label()">
        @for (b of bands(); track b.key) {
          <rect class="band" [attr.x]="P.l" [attr.width]="W() - P.l - P.r" [attr.y]="b.y" [attr.height]="b.h" [attr.fill]="b.color" />
          <text class="bl" [attr.x]="W() - P.r - 6" [attr.y]="b.y + 13" text-anchor="end" [attr.fill]="b.color">{{ b.label }}</text>
        }
        @for (t of yTicks; track t) {
          <text class="ax" [attr.x]="P.l - 6" [attr.y]="y(t) + 4" text-anchor="end">{{ t }}%</text>
        }
        @for (t of xTicks(); track t.i) {
          <text class="ax" [attr.x]="x(t.i)" [attr.y]="H - 6" text-anchor="middle">{{ t.label }}</text>
        }
        @if (geo(); as g) {
          <path class="area" [attr.d]="g.area" />
          <path class="line" [attr.d]="g.line" />
        }
        @if (focus(); as f) {
          <line class="mark" [attr.x1]="f.x" [attr.x2]="f.x" [attr.y1]="P.t" [attr.y2]="H - P.b" />
          <circle class="pt" [attr.cx]="f.x" [attr.cy]="f.y" r="5" [attr.stroke]="f.color" />
        }
      </svg>
      @if (focus(); as f) {
        <span class="tip" [class.flip-l]="f.x < 90" [class.flip-r]="f.x > W() - 90" [style.left.px]="f.x" [style.top.px]="f.y - 46">
          <b>{{ f.value }}%</b> {{ f.level }} <small>{{ f.label }}</small>
        </span>
      }
      @if (!values().length) { <span class="none">Collecting crowd history…</span> }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .sum { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; margin: -4px 0 10px; }
    .val { font: 650 26px/1 var(--sw-font); font-variant-numeric: tabular-nums; }
    .lvl { font-size: 12px; font-weight: 600; padding: 3px 9px; border-radius: 999px; color: var(--c); background: color-mix(in srgb, var(--c) 16%, transparent); }
    .chg { font-size: 13px; color: var(--sw-text-2); }
    .chg.up { color: #ffb28a; } .chg.down { color: #8ff0c4; }
    .pk { font-size: 12px; color: var(--sw-text-3); margin-left: auto; }
    .wrap { position: relative; }
    svg { width: 100%; display: block; overflow: visible; }
    .band { opacity: .07; }
    .bl { font: 600 10.5px var(--sw-font); opacity: .75; letter-spacing: .02em; }
    .ax { fill: var(--sw-text-3); font: 500 11px var(--sw-font); font-variant-numeric: tabular-nums; }
    .area { fill: rgba(214, 243, 60, .10); }
    .line { fill: none; stroke: var(--sw-lime); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
    .mark { stroke: rgba(243, 244, 239, .35); stroke-width: 1; stroke-dasharray: 3 4; }
    .pt { fill: #111214; stroke-width: 2.5; }
    .tip { position: absolute; transform: translateX(-50%); padding: 5px 10px; border-radius: 10px; white-space: nowrap; pointer-events: none;
      background: rgba(20, 21, 24, .92); border: 1px solid var(--sw-line-strong); color: var(--sw-text-2); font: 500 12px var(--sw-font); }
    .tip b { color: var(--sw-text); font-variant-numeric: tabular-nums; } .tip small { color: var(--sw-text-3); margin-left: 4px; }
    .flip-l { transform: none; } .flip-r { transform: translateX(-100%); }
    .none { position: absolute; inset: 0; display: grid; place-items: center; color: var(--sw-text-3); font-size: 13px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PulseChartComponent {
  readonly series = input.required<DensitySeries[]>();
  /** Zone to draw; null = capacity-weighted festival average. */
  readonly highlight = input<string | null>(null);
  /** zoneId → capacity, used for the weighted average. */
  readonly weights = input<Record<string, number>>({});
  readonly height = input(170);

  readonly hover = signal<number | null>(null);
  readonly W = hostWidth(420);
  get H() { return this.height(); }
  readonly P = { l: 38, r: 4, t: 6, b: 24 };
  readonly yTicks = [0, 40, 70, 100];

  /** One value per timestamp: the chosen zone, or the average of every zone weighted by capacity. */
  readonly values = computed(() => {
    const hl = this.highlight();
    const rows = hl ? this.series().filter((s) => s.zoneId === hl) : this.series();
    const w = this.weights();
    const acc = new Map<string, { sum: number; cap: number }>();
    for (const s of rows) {
      const c = hl ? 1 : (w[s.zoneId] ?? 1);
      for (const p of s.points) {
        const a = acc.get(p.at) ?? { sum: 0, cap: 0 };
        a.sum += p.densityPct * c; a.cap += c;
        acc.set(p.at, a);
      }
    }
    return [...acc.entries()].sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]))
      .map(([at, a]) => ({ at, t: Date.parse(at), v: Math.round(a.sum / a.cap) }));
  });

  x(i: number) { const n = Math.max(1, this.values().length - 1); return this.P.l + 4 + (i / n) * (this.W() - this.P.l - this.P.r - 8); }
  y(v: number) { return this.P.t + (1 - v / 100) * (this.H - this.P.t - this.P.b); }

  readonly bands = computed(() => {
    let top = 100;
    return CROWD_BANDS.map((b) => { const r = { ...b, y: this.y(top), h: this.y(b.min) - this.y(top) }; top = b.min; return r; });
  });

  readonly xTicks = computed(() => {
    const v = this.values();
    const want = Math.max(2, Math.floor(this.W() / 90));
    const every = Math.max(1, Math.ceil(v.length / want));
    return v.map((p, i) => ({ i, label: hhmm(p.at) })).filter((t) => t.i % every === 0 && t.i < v.length - every / 2 || t.i === v.length - 1);
  });

  readonly geo = computed(() => {
    const v = this.values();
    if (!v.length) return null;
    const pts = v.map((p, i) => [this.x(i), this.y(p.v)] as [number, number]);
    const line = smoothPath(pts);
    const base = this.y(0).toFixed(1);
    return { line, area: `${line}L${pts.at(-1)![0].toFixed(1)},${base}L${pts[0][0].toFixed(1)},${base}Z` };
  });

  /** Level now and the change against about 30 minutes earlier. */
  readonly now = computed(() => {
    const v = this.values();
    const last = v.at(-1);
    if (!last) return null;
    const target = last.t - 30 * 60_000;
    const prev = [...v].reverse().find((p) => p.t <= target) ?? (v.length > 1 ? v[0] : null);
    const mins = prev ? Math.round((last.t - prev.t) / 60_000) : 0;
    const b = crowdBand(last.v);
    return { value: last.v, level: b.label, color: b.color, change: prev ? last.v - prev.v : null, since: mins >= 60 ? `${Math.round(mins / 60)} h` : `${mins} min` };
  });

  readonly peak = computed(() => {
    const v = this.values();
    if (v.length < 3) return null;
    const p = v.reduce((a, b) => (b.v > a.v ? b : a));
    return { value: p.v, label: hhmm(p.at) };
  });

  readonly focus = computed(() => {
    const i = this.hover();
    const v = this.values();
    if (i === null || !v[i]) return null;
    const b = crowdBand(v[i].v);
    return { x: this.x(i), y: this.y(v[i].v), value: v[i].v, level: b.label, color: b.color, label: hhmm(v[i].at) };
  });

  readonly label = computed(() => {
    const n = this.now();
    return `Crowd level over time${this.highlight() ? '' : ', whole festival'}${n ? `: ${n.value}% now, ${n.level}` : ''}`;
  });

  abs(n: number) { return Math.abs(n); }

  move(ev: MouseEvent) {
    const n = this.values().length;
    if (!n) return;
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const i = Math.round(((ev.clientX - rect.left - this.P.l - 4) / (this.W() - this.P.l - this.P.r - 8)) * (n - 1));
    this.hover.set(Math.max(0, Math.min(n - 1, i)));
  }
}
