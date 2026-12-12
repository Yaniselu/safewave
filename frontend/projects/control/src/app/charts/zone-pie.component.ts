import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ZoneRow, compact } from '@sw/shared';
import { hostWidth } from './measure';
import { GLASS_SERIES } from './palette';

interface Slice {
  id: string; name: string; people: number; density: number; share: number; color: string;
  top: string; side: string; lx: number; ly: number; ex: number; ey: number; anchor: 'start' | 'end'; selected: boolean; other: boolean;
}

/**
 * "Crowd share by zone": a tilted, exploded polar pie. A slice's angle is the zone's share of the
 * people on site; its radius grows with how full the zone is, so big-and-packed zones stand out.
 */
@Component({
  selector: 'sw-zone-pie',
  template: `
    <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" role="img" aria-label="Share of people on site by zone">
      <!-- plate -->
      <ellipse class="plate-side" [attr.cx]="cx()" [attr.cy]="cy() + depth" [attr.rx]="R()" [attr.ry]="R() * tilt" />
      <ellipse class="plate" [attr.cx]="cx()" [attr.cy]="cy()" [attr.rx]="R()" [attr.ry]="R() * tilt" />
      <ellipse class="ring" [attr.cx]="cx()" [attr.cy]="cy()" [attr.rx]="R() * 0.66" [attr.ry]="R() * 0.66 * tilt" />
      @for (s of slices(); track s.id) {
        <path class="side" [class.sel]="s.selected" [attr.d]="s.side" [attr.fill]="s.color" />
      }
      @for (s of slices(); track s.id) {
        <path class="top" [class.sel]="s.selected" [class.other]="s.other" [attr.d]="s.top" [attr.fill]="s.color"
          (click)="!s.other && pick.emit(s.id)" [attr.tabindex]="s.other ? null : 0" [attr.role]="s.other ? null : 'button'"
          (keydown.enter)="!s.other && pick.emit(s.id)" [attr.aria-label]="s.name + ': ' + s.share + '% of people, ' + s.density + '% full'" />
      }
      @for (s of slices(); track s.id) {
        @if (s.share >= 3) {
          <polyline class="lead" [attr.points]="s.ex + ',' + s.ey + ' ' + (s.anchor === 'start' ? s.lx - 6 : s.lx + 6) + ',' + (s.ly - 4)" />
          <text class="lbl" [attr.x]="s.lx" [attr.y]="s.ly" [attr.text-anchor]="s.anchor">
            <tspan class="n">{{ s.name }}</tspan>
            <tspan class="v" [attr.x]="s.lx" dy="12">{{ s.share }}% · {{ s.density }}% full</tspan>
          </text>
        }
      }
    </svg>
    <p class="foot">{{ total() }} people · angle = share on site, radius = how full</p>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 6px; }
    svg { width: 100%; display: block; overflow: visible; }
    svg { animation: pie-in .9s var(--sw-ease) both; transform-origin: center; }
    @keyframes pie-in { from { opacity: 0; transform: scale(.85) rotate(-8deg); } to { opacity: 1; transform: none; } }
    .plate { fill: rgba(243, 244, 239, .07); stroke: rgba(243, 244, 239, .16); }
    .plate-side { fill: rgba(0, 0, 0, .35); }
    .ring { fill: none; stroke: rgba(214, 243, 60, .55); stroke-width: 1.2; }
    .top { cursor: pointer; stroke: rgba(243, 244, 239, .55); stroke-width: .8; fill-opacity: .82; transition: fill-opacity .2s; }
    .top.other { cursor: default; }
    .side { fill-opacity: .55; filter: brightness(.55); pointer-events: none; }
    .top:hover:not(.other), .top:focus-visible { fill-opacity: 1; stroke: #fff; outline: none; }
    .top.sel { fill: var(--sw-lime); fill-opacity: .92; stroke: #fff; }
    .side.sel { fill: var(--sw-lime); }
    .top:focus { outline: none; }
    .lbl { pointer-events: none; }
    .lead { fill: none; stroke: rgba(243, 244, 239, .3); stroke-width: 1; pointer-events: none; }
    .lbl .n { fill: var(--sw-text); font: 600 10.5px var(--sw-font); }
    .lbl .v { fill: var(--sw-text-2); font: 500 9.5px var(--sw-font); font-variant-numeric: tabular-nums; }
    .foot { font-size: 11.5px; color: var(--sw-text-3); text-align: center; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ZonePieComponent {
  readonly zones = input.required<ZoneRow[]>();
  readonly selected = input<string | null>(null);
  readonly pick = output<string>();

  readonly W = hostWidth(360);
  readonly H = 280;
  readonly tilt = 0.56;
  readonly depth = 12;
  readonly cx = computed(() => this.W() / 2);
  readonly cy = computed(() => this.H / 2 - 4);
  readonly R = computed(() => Math.max(60, Math.min(this.W() / 2 - 100, (this.H / 2 - 34) / this.tilt)));

  readonly total = computed(() => compact(this.zones().reduce((a, z) => a + z.peopleEstimate, 0)));

  readonly slices = computed<Slice[]>(() => {
    const rows = [...this.zones()].filter((z) => z.peopleEstimate > 0).sort((a, b) => b.peopleEstimate - a.peopleEstimate);
    const sum = rows.reduce((a, z) => a + z.peopleEstimate, 0);
    if (!sum) return [];
    const head = rows.slice(0, 6);
    const tail = rows.slice(6);
    const items = head.map((z, i) => ({ id: z.zoneId, name: z.name, people: z.peopleEstimate, density: z.densityPct, color: GLASS_SERIES[i % GLASS_SERIES.length], other: false }));
    if (tail.length) {
      const people = tail.reduce((a, z) => a + z.peopleEstimate, 0);
      const cap = tail.reduce((a, z) => a + z.capacity, 0);
      items.push({ id: 'other', name: `${tail.length} other zones`, people, density: cap ? Math.round((people / cap) * 100) : 0, color: GLASS_SERIES[6], other: true });
    }
    const R = this.R(), cx = this.cx(), cy = this.cy(), t = this.tilt, d = this.depth;
    let a0 = -Math.PI / 2 - 0.35;
    const built = items.map((it) => {
      const sweep = (it.people / sum) * Math.PI * 2;
      const a1 = a0 + sweep;
      const mid = (a0 + a1) / 2;
      const r = R * (0.5 + 0.5 * Math.min(1, it.density / 100));
      const gap = 6; // explode each slice outwards a little
      const ox = Math.cos(mid) * gap, oy = Math.sin(mid) * gap * t;
      const pt = (a: number, rr: number, dy = 0) => [cx + ox + Math.cos(a) * rr, cy + oy + Math.sin(a) * rr * t + dy] as const;
      const large = sweep > Math.PI ? 1 : 0;
      const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r);
      const c = pt(0, 0);
      const f = (n: number) => n.toFixed(1);
      const top = `M${f(c[0])},${f(c[1])}L${f(x0)},${f(y0)}A${f(r)},${f(r * t)} 0 ${large} 1 ${f(x1)},${f(y1)}Z`;
      // Extruded rim: only the front-facing part of the arc (angles in (0, π), y grows downwards).
      let side = '';
      for (const k of [-1, 0, 1]) {
        const sa = Math.max(a0, k * Math.PI * 2), sb = Math.min(a1, k * Math.PI * 2 + Math.PI);
        if (sb - sa < 0.002) continue;
        const [p0x, p0y] = pt(sa, r), [p1x, p1y] = pt(sb, r);
        const lg = sb - sa > Math.PI ? 1 : 0;
        side += `M${f(p0x)},${f(p0y)}A${f(r)},${f(r * t)} 0 ${lg} 1 ${f(p1x)},${f(p1y)}L${f(p1x)},${f(p1y + d)}A${f(r)},${f(r * t)} 0 ${lg} 0 ${f(p0x)},${f(p0y + d)}Z`;
      }
      // Edge point the leader line starts from (top face, at the slice's mid angle).
      const ex = cx + ox + Math.cos(mid) * r * 0.85, ey = cy + oy + Math.sin(mid) * r * t * 0.85;
      const anchor: Slice['anchor'] = Math.cos(mid) >= 0 ? 'start' : 'end';
      const lx = cx + (anchor === 'start' ? 1 : -1) * (R + 18);
      const ly = cy + Math.sin(mid) * (R * t + d) + 4;
      a0 = a1;
      return {
        ...it, share: Math.round((it.people / sum) * 100), top, side, lx, ly, ex, ey, anchor,
        selected: it.id === this.selected(),
      };
    });
    // Two label columns (left / right); push labels apart so they never overlap.
    for (const side of ['start', 'end'] as const) {
      const col = built.filter((b) => b.anchor === side && b.share >= 3).sort((a, b) => a.ly - b.ly);
      for (let i = 1; i < col.length; i++) col[i].ly = Math.max(col[i].ly, col[i - 1].ly + 26);
      const overflow = (col.at(-1)?.ly ?? 0) - (this.H - 18);
      if (overflow > 0) col.forEach((b) => (b.ly -= overflow));
      for (let i = col.length - 2; i >= 0; i--) col[i].ly = Math.min(col[i].ly, col[i + 1].ly - 26);
    }
    return built;
  });
}
