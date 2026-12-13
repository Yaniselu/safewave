import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

export interface HeatSeries { zoneId: string; name: string; points: { at: string; densityPct: number; peakPct?: number }[]; }

/** Crowd levels shared with the map: the same 40 / 70 / 85 % thresholds and colours. */
const BANDS = [
  { min: 85, key: 'vb', label: 'Very busy', range: '85%+', color: '#ff4d6d' },
  { min: 70, key: 'cr', label: 'Crowded', range: '70–85%', color: '#ff8a3d' },
  { min: 40, key: 'bu', label: 'Busy', range: '40–70%', color: '#ffc93d' },
  { min: 0, key: 'fr', label: 'Free', range: 'under 40%', color: '#2fe09b' },
] as const;
const band = (pct: number) => BANDS.find((b) => pct >= b.min)!;

interface Cell { v: number | null; peak: number | null; color: string; alpha: number; }
interface Row { zoneId: string; name: string; cells: Cell[]; peak: number; peakAt: string; busyMin: number; now: number | null; }

/**
 * "Which zone was crowded, and when?" One row per zone (most crowded first), one column per time
 * slot, coloured with the map's crowd levels. Read it like a timetable: red blocks are the moments
 * to plan for. Each row ends with the peak and how long the zone was very busy.
 */
@Component({
  selector: 'sw-crowd-heatmap',
  template: `
    @if (rows().length && cols().length) {
      <div class="takeaways">
        @if (top(); as t) {
          <div class="tk"><small>Most crowded</small><b>{{ t.name }}</b><span>peak {{ t.peak }}% at {{ t.peakAt }}</span></div>
        }
        <div class="tk"><small>Very busy (85%+)</small>
          @if (veryBusy().length) { <b>{{ veryBusy().length }} {{ veryBusy().length === 1 ? 'zone' : 'zones' }}</b><span>{{ veryBusyText() }}</span> }
          @else { <b>No zone</b><span>stayed under 85% in this period</span> }
        </div>
        @if (rush(); as r) { <div class="tk"><small>Rush time</small><b>{{ r.label }}</b><span>average {{ r.avg }}% across all zones</span></div> }
      </div>

      <div class="legend" aria-hidden="true">
        @for (b of bandsLow; track b.key) { <span><i [style.background]="b.color"></i>{{ b.label }} <em>{{ b.range }}</em></span> }
        <span><i class="nd"></i>No reading</span>
        <span class="hint">Each square = {{ slotLabel() }} · hover for details</span>
      </div>

      <div class="hm" role="table" [attr.aria-label]="'Crowd level per zone, ' + slotLabel() + ' slots'" (mouseleave)="tip.set(null)">
        <div class="hrow head" role="row">
          <span class="zn" role="columnheader">Zone</span>
          <div class="cells" [style.grid-template-columns]="'repeat(' + cols().length + ', minmax(0, 1fr))'">
            @for (c of cols(); track $index) { <span class="tick" role="columnheader">{{ c.show ? c.label : '' }}</span> }
          </div>
          <span class="sm" role="columnheader">Peak</span>
          <span class="sm" role="columnheader">Very busy</span>
        </div>
        @for (r of rows(); track r.zoneId) {
          <div class="hrow" role="row">
            <span class="zn" role="rowheader" [title]="r.name">{{ r.name }}</span>
            <div class="cells" [style.grid-template-columns]="'repeat(' + cols().length + ', minmax(0, 1fr))'">
              @for (c of r.cells; track $index) {
                <span class="c" role="cell" [style.background]="c.color" [style.opacity]="c.alpha"
                      [attr.aria-label]="c.v == null ? 'no data' : c.v + '%'"
                      (mouseenter)="tip.set({ r: r, i: $index, e: $event })"></span>
              }
            </div>
            <span class="sm pk" role="cell" [style.color]="peakColor(r.peak)">{{ r.peak }}%</span>
            <span class="sm" role="cell">{{ r.busyMin ? dur(r.busyMin) : '—' }}</span>
          </div>
        }
      </div>
      @if (tip(); as t) {
        <div class="tip" [style.left.px]="tipX(t.e)" [style.top.px]="tipY(t.e)">
          <b>{{ t.r.name }}</b>
          <span>{{ cols()[t.i].full }}</span>
          @if (t.r.cells[t.i].v != null) {
            <span><i [style.background]="t.r.cells[t.i].color"></i>{{ bandOf(t.r.cells[t.i].v!) }} · avg {{ t.r.cells[t.i].v }}%, peak {{ t.r.cells[t.i].peak }}%</span>
          } @else { <span class="dim">No readings</span> }
        </div>
      }
    } @else {
      <p class="empty">No crowd readings in this period yet.</p>
    }
  `,
  styles: [`
    :host { display: block; position: relative; }
    .takeaways { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
    .tk { padding: 12px 14px; border-radius: 16px; background: var(--sw-surface); border: 1px solid var(--sw-line); display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .tk small { font-size: 12px; color: var(--sw-text-3); } .tk b { font-size: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tk span { font-size: 12.5px; color: var(--sw-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; color: var(--sw-text-2); margin-bottom: 10px; align-items: center; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; } .legend i { width: 12px; height: 12px; border-radius: 3px; }
    .legend i.nd { background: var(--sw-surface-2); outline: 1px solid var(--sw-line); }
    .legend em { font-style: normal; color: var(--sw-text-3); } .legend .hint { margin-left: auto; color: var(--sw-text-3); }
    .hm { display: flex; flex-direction: column; gap: 4px; }
    .hrow { display: grid; grid-template-columns: 150px minmax(0, 1fr) 54px 74px; gap: 10px; align-items: center; }
    .zn { font-size: 12.5px; color: var(--sw-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cells { display: grid; gap: 2px; }
    .c { height: 22px; border-radius: 4px; transition: transform .12s; }
    .c:hover { transform: scaleY(1.15); outline: 2px solid rgba(255,255,255,.7); outline-offset: 0; }
    .head .zn, .head .sm { font-size: 11px; color: var(--sw-text-3); }
    .tick { font: 10.5px var(--sw-font-mono); color: var(--sw-text-3); white-space: nowrap; overflow: visible; }
    .sm { font-size: 12.5px; text-align: right; color: var(--sw-text-2); font-variant-numeric: tabular-nums; }
    .pk { font-weight: 600; }
    .tip { position: fixed; z-index: 30; pointer-events: none; background: rgba(26, 27, 29, .96); border: 1px solid var(--sw-line-strong); border-radius: 12px; padding: 8px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 3px; box-shadow: 0 10px 30px rgba(0,0,0,.45); min-width: 190px; }
    .tip span { display: flex; align-items: center; gap: 6px; color: var(--sw-text-2); } .tip i { width: 9px; height: 9px; border-radius: 2px; } .tip .dim { color: var(--sw-text-3); }
    .empty { color: var(--sw-text-3); font-size: 13px; padding: 24px 0; text-align: center; }
    @media (max-width: 760px) {
      .takeaways { grid-template-columns: minmax(0, 1fr); }
      .hrow { grid-template-columns: 96px minmax(0, 1fr) 40px; } .hrow > :last-child { display: none; }
      .legend .hint { display: none; }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CrowdHeatmapComponent {
  readonly series = input.required<HeatSeries[]>();
  readonly from = input<string | null>(null);
  readonly bucketSeconds = input(3600);
  readonly tip = signal<{ r: Row; i: number; e: MouseEvent } | null>(null);
  readonly bandsLow = [...BANDS].reverse();

  /** Fixed slot grid from `from` to now, so gaps show as empty squares instead of shifting columns. */
  readonly cols = computed(() => {
    const step = this.bucketSeconds() * 1000;
    const all = this.series().flatMap((s) => s.points.map((p) => Date.parse(p.at)));
    const start0 = this.from() ? Date.parse(this.from()!) : all.length ? Math.min(...all) : Date.now();
    const start = Math.floor(start0 / step) * step;
    const end = Math.floor(Date.now() / step) * step;
    const n = Math.max(1, Math.min(96, Math.round((end - start) / step) + 1));
    const multiDay = new Date(start).toDateString() !== new Date(end).toDateString();
    const every = Math.max(1, Math.ceil(n / 8));
    return Array.from({ length: n }, (_, i) => {
      const t = new Date(start + i * step);
      const hm = t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      const day = t.toLocaleDateString('en-GB', { weekday: 'short' });
      return { t: t.getTime(), label: multiDay ? `${day} ${hm}` : hm, show: i % every === 0, full: `${day} ${hm} – ${new Date(t.getTime() + step).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` };
    });
  });

  readonly rows = computed<Row[]>(() => {
    const cols = this.cols();
    const step = this.bucketSeconds() * 1000;
    const idx = new Map(cols.map((c, i) => [c.t, i]));
    return this.series().map((s) => {
      const cells: Cell[] = cols.map(() => ({ v: null, peak: null, color: 'var(--sw-surface-2)', alpha: 1 }));
      for (const p of s.points) {
        const i = idx.get(Math.floor(Date.parse(p.at) / step) * step);
        if (i == null) continue;
        const peak = p.peakPct ?? p.densityPct;
        const b = band(p.densityPct);
        // Quiet squares recede so the eye lands on the busy moments.
        cells[i] = { v: p.densityPct, peak, color: b.color, alpha: b.key === 'fr' ? 0.35 : b.key === 'bu' ? 0.7 : 1 };
      }
      let peak = 0, peakAt = '—', busy = 0;
      cells.forEach((c, i) => {
        if (c.peak != null && c.peak > peak) { peak = c.peak; peakAt = cols[i].label; }
        if (c.v != null && c.v >= 85) busy += this.bucketSeconds() / 60;
      });
      const last = [...cells].reverse().find((c) => c.v != null);
      return { zoneId: s.zoneId, name: s.name, cells, peak, peakAt, busyMin: Math.round(busy), now: last?.v ?? null };
    }).sort((a, b) => b.busyMin - a.busyMin || b.peak - a.peak);
  });

  readonly top = computed(() => [...this.rows()].sort((a, b) => b.peak - a.peak)[0] ?? null);
  readonly veryBusy = computed(() => this.rows().filter((r) => r.busyMin > 0));
  readonly veryBusyText = computed(() => this.veryBusy().slice(0, 2).map((r) => `${r.name} ${this.dur(r.busyMin)}`).join(', ') + (this.veryBusy().length > 2 ? '…' : ''));
  /** The time slot with the highest average density across all zones. */
  readonly rush = computed(() => {
    const rows = this.rows();
    let best = -1, bi = -1;
    this.cols().forEach((_, i) => {
      const vs = rows.map((r) => r.cells[i].v).filter((v): v is number => v != null);
      if (vs.length < Math.max(1, rows.length / 2)) return;
      const avg = vs.reduce((a, b) => a + b, 0) / vs.length;
      if (avg > best) { best = avg; bi = i; }
    });
    return bi < 0 ? null : { label: this.cols()[bi].full, avg: Math.round(best) };
  });
  readonly slotLabel = computed(() => this.dur(this.bucketSeconds() / 60));

  dur(min: number) {
    if (min < 60) return `${Math.round(min)} min`;
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  bandOf(v: number) { return band(v).label; }
  peakColor(v: number) { return v >= 70 ? band(v).color : 'var(--sw-text)'; }
  tipX(e: MouseEvent) { return Math.min(e.clientX + 14, window.innerWidth - 220); }
  tipY(e: MouseEvent) { return e.clientY + 16; }
}
