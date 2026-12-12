import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Analytics, ApiService, CATEGORY_LABEL, FeedbackSummary, IconComponent, NumberTickerComponent, errorMessage } from '@sw/shared';
import { DensityLinesComponent } from '../charts/density-lines.component';
import { HBarsComponent, HBarRow } from '../charts/hbars.component';
import { CATEGORY_ORDER, CATEGORY_SHORT, SERIES, hhmm } from '../charts/palette';
import { StackedBarsComponent } from '../charts/stacked-bars.component';
import { OpsStore } from '../core/ops.store';

const HELP_ORDER = ['UNWELL', 'INJURY', 'LOST_PERSON', 'UNSAFE', 'ACCESSIBILITY', 'OTHER'] as const;
const HELP_SHORT: Record<string, string> = { UNWELL: 'Unwell', INJURY: 'Injury', LOST_PERSON: 'Lost person', UNSAFE: 'Unsafe', ACCESSIBILITY: 'Accessibility', OTHER: 'Other' };
const HELP_COLOR: Record<string, string> = Object.fromEntries(HELP_ORDER.map((k, i) => [k, SERIES[i]]));

@Component({
  selector: 'sw-analytics',
  imports: [IconComponent, NumberTickerComponent, StackedBarsComponent, DensityLinesComponent, HBarsComponent],
  template: `
    <div class="page">
      <div class="page-title">
        <div><p class="eyebrow">Post-event insight · live</p><h1>Analytics</h1></div>
        <div class="actions">
          <div class="seg" role="tablist" aria-label="Time range">
            @for (h of [6, 24, 48]; track h) { <button role="tab" [class.on]="hours() === h" (click)="hours.set(h)">{{ h }} h</button> }
          </div>
        </div>
      </div>

      @if (error()) { <div class="panel empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div> }
      @else if (!data()) { <div class="grid two">@for (i of [1,2,3,4]; track i) { <div class="panel skeleton" style="height: 320px"></div> }</div> }
      @else {
        @let a = data()!;
        <section class="stats">
          <div class="panel stat"><span class="l">Reports</span><span class="v"><sw-number [value]="totalReports()" /></span><span class="s">last {{ a.hours }} h</span></div>
          <div class="panel stat"><span class="l">Help requests</span><span class="v"><sw-number [value]="totalHelp()" /></span><span class="s">last {{ a.hours }} h</span></div>
          <div class="panel stat ai"><span class="l"><sw-icon name="sparkles" [size]="13" /> Analyzed by AI</span><span class="v"><sw-number [value]="a.ai.analyzed" /></span>
            <span class="s">{{ a.ai.fallback }} via rule-based fallback</span></div>
          <div class="panel stat ai"><span class="l"><sw-icon name="sparkles" [size]="13" /> Reporter & AI agree</span>
            <span class="v">@if (agreement() != null) { <sw-number [value]="agreement()!" suffix="%" /> } @else { — }</span>
            <span class="s">{{ a.ai.reclassified }} reclassified · avg conf. {{ a.ai.avgConfidence != null ? (a.ai.avgConfidence * 100).toFixed(0) + '%' : '—' }}</span></div>
          <div class="panel stat ai"><span class="l"><sw-icon name="layers" [size]="13" /> Duplicates grouped</span><span class="v"><sw-number [value]="a.ai.duplicates" /></span><span class="s">{{ a.ai.insightsLast24h }} AI insights in 24 h</span></div>
          @if (feedback(); as f) {
            <div class="panel stat"><span class="l"><sw-icon name="star" [size]="13" /> Participant rating</span>
              <span class="v">{{ f.averageRating != null ? f.averageRating.toFixed(1) : '—' }}<small>/5</small></span>
              <span class="s">safety {{ f.averageSafety != null ? f.averageSafety.toFixed(1) : '—' }}/5 · {{ f.count }} ratings</span></div>
          }
        </section>

        <div class="grid two">
          <section class="panel card">
            <div class="card-head"><h2>Reports over time</h2>
              <button class="btn ghost sm" (click)="table.set(!table())">{{ table() ? 'Chart' : 'Table' }}</button></div>
            @if (table()) {
              <div class="tbl scroll-thin"><table class="table">
                <thead><tr><th>Time</th>@for (k of catOrder; track k) { <th class="num">{{ catShort[k] }}</th> }</tr></thead>
                <tbody>@for (b of a.reports; track b.at) { <tr><td class="mono">{{ hhmm(b.at) }}</td>@for (k of catOrder; track k) { <td class="num">{{ b.counts[k] ?? 0 }}</td> }</tr> }</tbody>
              </table></div>
            } @else { <sw-stacked-bars [buckets]="a.reports" /> }
          </section>
          <section class="panel card">
            <div class="card-head"><h2>Help requests over time</h2></div>
            <sw-stacked-bars [buckets]="a.help" [order]="helpOrder" [labels]="helpShort" [colors]="helpColor" />
          </section>
        </div>

        <section class="panel card wide">
          <div class="card-head"><h2>Crowd density by zone</h2><span class="sim-badge">Simulated sensors</span></div>
          <sw-density-lines [series]="a.crowd" [highlight]="topZones()" />
        </section>

        <div class="grid three">
          <section class="panel card">
            <div class="card-head"><h2>Avg. time to resolve</h2><span class="sub">by category</span></div>
            <sw-hbars [data]="resolution()" unit=" min" color="#338ced" />
          </section>
          <section class="panel card">
            <div class="card-head"><h2>Report hotspots</h2><span class="sub">reports per zone</span></div>
            <sw-hbars [data]="hotspots()" color="#338ced" />
          </section>
          <section class="panel card">
            <div class="card-head"><h2>Team load</h2><span class="sub">right now</span></div>
            <table class="table compact">
              <thead><tr><th>Team</th><th class="num">Avail.</th><th class="num">Busy</th><th class="num">Off</th><th class="num">Done 24h</th></tr></thead>
              <tbody>@for (t of a.teams; track t.teamId) {
                <tr><td>{{ t.team }}</td><td class="num">{{ t.available }}</td><td class="num">{{ t.busy }}</td><td class="num faint">{{ t.offDuty }}</td><td class="num">{{ t.completedLast24h }}</td></tr>
              }</tbody>
            </table>
          </section>
        </div>
      }
    </div>
  `,
  styles: [`
    .stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
    .stat { padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
    .stat.ai { border-color: rgba(167,139,250,.25); }
    .l { font-size: 12.5px; color: var(--sw-text-2); display: flex; gap: 6px; align-items: center; }
    .v { font: 650 26px/1.15 var(--sw-font-display); small { font-size: 14px; color: var(--sw-text-3); } }
    .s { font-size: 12px; color: var(--sw-text-3); }
    .two { grid-template-columns: 1fr 1fr; margin-bottom: 16px; }
    .three { grid-template-columns: 1fr 1fr 1fr; }
    .wide { margin-bottom: 16px; }
    .tbl { max-height: 270px; overflow: auto; }
    .table.compact td, .table.compact th { padding: 8px 6px; }
    @media (max-width: 1300px) { .stats { grid-template-columns: repeat(3, 1fr); } .three { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 1000px) { .two, .three { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  readonly hours = signal(24);
  readonly data = signal<Analytics | null>(null);
  readonly feedback = signal<FeedbackSummary | null>(null);
  readonly error = signal<string | null>(null);
  readonly table = signal(false);
  readonly catOrder = CATEGORY_ORDER;
  readonly catShort = CATEGORY_SHORT;
  readonly helpOrder = HELP_ORDER;
  readonly helpShort = HELP_SHORT;
  readonly helpColor = HELP_COLOR;
  readonly hhmm = hhmm;

  readonly totalReports = computed(() => (this.data()?.reports ?? []).reduce((a, b) => a + Object.values(b.counts).reduce((x, y) => x + y, 0), 0));
  readonly totalHelp = computed(() => (this.data()?.help ?? []).reduce((a, b) => a + Object.values(b.counts).reduce((x, y) => x + y, 0), 0));
  readonly agreement = computed(() => { const ai = this.data()?.ai; return ai && ai.agreed + ai.reclassified > 0 ? Math.round((ai.agreed / (ai.agreed + ai.reclassified)) * 100) : null; });
  /** Highlight the three zones that are busiest right now; the rest stay as context lines. */
  readonly topZones = computed(() => [...(this.data()?.crowd ?? [])].sort((a, b) => (b.points.at(-1)?.densityPct ?? 0) - (a.points.at(-1)?.densityPct ?? 0)).slice(0, 3).map((s) => s.zoneId));
  readonly resolution = computed<HBarRow[]>(() => (this.data()?.resolution ?? []).map((r) => ({
    key: r.category, label: CATEGORY_LABEL[r.category as keyof typeof CATEGORY_LABEL] ?? r.category,
    value: r.avgMinutes != null ? Math.round(r.avgMinutes) : null, note: `${r.resolved} resolved`,
  })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1)));
  readonly hotspots = computed<HBarRow[]>(() => (this.data()?.zoneRanking ?? []).filter((z) => z.reports > 0).slice(0, 8).map((z) => ({ key: z.zoneId, label: z.name, value: z.reports })));

  constructor() {
    effect(() => { this.hours(); this.store.reportsVersion(); this.store.helpVersion(); untracked(() => this.load()); });
  }

  async load() {
    const fid = this.store.festivalId();
    if (!fid) return;
    try {
      const [a, f] = await Promise.all([firstValueFrom(this.api.analytics(fid, this.hours())), firstValueFrom(this.api.feedbackSummary(fid)).catch(() => null)]);
      this.data.set(a); this.feedback.set(f); this.error.set(null);
    } catch (e) { this.error.set(errorMessage(e)); }
  }
}
