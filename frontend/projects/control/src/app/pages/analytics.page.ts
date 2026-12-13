import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  Analytics, ApiService, Bucket, AuthService, CATEGORY_LABEL, FeedbackSummary, IconComponent, NumberTickerComponent, REQUESTED_TEAM_LABEL, RequestedTeam,
  RevealDirective, ToastService, errorMessage,
} from '@sw/shared';
import { CrowdHeatmapComponent } from '../charts/crowd-heatmap.component';
import { HBarsComponent, HBarRow } from '../charts/hbars.component';
import { CATEGORY_ORDER, CATEGORY_SHORT, SERIES, hhmm } from '../charts/palette';
import { ActivityChartComponent } from '../charts/activity-chart.component';
import { OpsStore } from '../core/ops.store';

const HELP_ORDER = ['UNWELL', 'INJURY', 'LOST_PERSON', 'UNSAFE', 'ACCESSIBILITY', 'OTHER'] as const;
const HELP_SHORT: Record<string, string> = { UNWELL: 'Unwell', INJURY: 'Injury', LOST_PERSON: 'Lost person', UNSAFE: 'Unsafe', ACCESSIBILITY: 'Accessibility', OTHER: 'Other' };
const HELP_COLOR: Record<string, string> = Object.fromEntries(HELP_ORDER.map((k, i) => [k, SERIES[i]]));

@Component({
  selector: 'sw-analytics',
  imports: [RouterLink, IconComponent, NumberTickerComponent, ActivityChartComponent, CrowdHeatmapComponent, HBarsComponent, RevealDirective],
  template: `
    <div class="page">
      <div class="page-title">
        <div><p class="eyebrow">Post-event insight · live</p><h1>Analytics</h1></div>
        <div class="actions">
          <div class="seg" role="tablist" aria-label="Time range">
            @for (r of ranges; track r.h) { <button role="tab" [class.on]="hours() === r.h" (click)="hours.set(r.h)">{{ r.label }}</button> }
          </div>
        </div>
      </div>

      @if (error()) { <div class="panel empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div> }
      @else if (!data()) { <div class="grid two">@for (i of [1,2,3,4]; track i) { <div class="panel skeleton" style="height: 320px"></div> }</div> }
      @else {
        @let a = data()!;
        <section class="stats">
          <div class="panel stat"><span class="l">Reports</span><span class="v"><sw-number [value]="totalReports()" /></span><span class="s">{{ rangeText() }}</span></div>
          <div class="panel stat"><span class="l">Help requests</span><span class="v"><sw-number [value]="totalHelp()" /></span><span class="s">{{ rangeText() }}</span></div>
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

        @if (a.organizer; as o) {
          <section class="org" aria-label="Organizer overview">
            <div class="panel card tix" swReveal>
              <div class="card-head"><h2><sw-icon name="badge-check" [size]="16" /> Ticket holders</h2>
                @if (canImport()) { <button class="btn ghost sm" (click)="importing.set(!importing())"><sw-icon name="plus" [size]="14" /> Import codes</button> }</div>
              <div class="ring-row">
                <svg viewBox="0 0 120 120" class="ring" aria-hidden="true">
                  <circle cx="60" cy="60" r="50" class="trk" />
                  <circle cx="60" cy="60" r="50" class="val draw" pathLength="1" [style.stroke-dasharray]="ticketPct() / 100 + ' 1'" transform="rotate(-90 60 60)" />
                </svg>
                <div class="ring-txt"><b><sw-number [value]="ticketPct()" suffix="%" /></b><small>verified</small></div>
                <ul class="legend-list">
                  <li><i class="lime"></i><span>Verified</span><b>{{ o.ticketsVerified }}</b></li>
                  <li><i></i><span>Imported codes</span><b>{{ o.ticketsTotal }}</b></li>
                  <li><i class="blue"></i><span>Help from ticket holders</span><b>{{ o.helpFromVerified }}</b></li>
                </ul>
              </div>
              @if (importing()) {
                <div class="imp">
                  <textarea class="input" rows="4" [value]="codes()" (input)="codes.set($any($event.target).value)" placeholder="Paste ticket codes, one per line or comma-separated"></textarea>
                  <div class="row"><input class="input grow" [value]="ticketType()" (input)="ticketType.set($any($event.target).value)" placeholder="Ticket type (e.g. Weekend pass)" />
                    <button class="btn primary" (click)="importCodes()" [disabled]="!parsedCodes().length || busy()">Import {{ parsedCodes().length || '' }}</button></div>
                  <p class="faint s">Codes are stored as one-way fingerprints. Duplicates are skipped.</p>
                </div>
              }
            </div>
            <div class="panel card" swReveal style="--d: 1">
              <div class="card-head"><h2><sw-icon name="phone-call" [size]="16" /> Who participants call</h2><span class="faint s">{{ rangeText() }}</span></div>
              <sw-hbars [data]="teamCalls()" color="#d6f33c" />
            </div>
            <div class="panel card resp" swReveal style="--d: 2">
              <div class="card-head"><h2><sw-icon name="hourglass" [size]="16" /> Help response</h2></div>
              <div class="kv">
                <div><span class="l">Avg. time to resolve</span><b>{{ o.avgHelpResolutionMin != null ? o.avgHelpResolutionMin + ' min' : '—' }}</b></div>
                <div><span class="l">Resolved</span><b><sw-number [value]="o.helpResolved" /></b></div>
                <div [class.warn]="o.helpWaitingOver10Min > 0"><span class="l">Waiting &gt; 10 min</span><b><sw-number [value]="o.helpWaitingOver10Min" /></b></div>
                <div><span class="l">Staff on duty</span><b>{{ onDuty() }}<small> / {{ staffTotal() }}</small></b></div>
              </div>
              @if (o.helpWaitingOver10Min > 0) { <a class="btn sm danger" routerLink="/help"><sw-icon name="hand-heart" [size]="14" /> Open help queue</a> }
            </div>
          </section>
        }

        <div class="grid two">
          <section class="panel card">
            <div class="card-head"><h2><sw-icon name="activity" [size]="16" /> When reports and help requests came in</h2>
              <button class="btn ghost sm" (click)="table.set(!table())">{{ table() ? 'Chart' : 'Table' }}</button></div>
            <div class="legend big-legend">
              <span><i style="background: var(--sw-lime)"></i>Reports <b>{{ totalReports() }}</b></span>
              <span><i style="background: var(--sw-coral)"></i>Help requests <b>{{ totalHelp() }}</b></span>
            </div>
            @if (table()) {
              <div class="tbl scroll-thin"><table class="table">
                <thead><tr><th>Time</th>@for (k of catOrder; track k) { <th class="num">{{ catShort[k] }}</th> }<th class="num">Help</th></tr></thead>
                <tbody>@for (b of a.reports; track b.at; let i = $index) { <tr><td class="mono">{{ slotLabel(b.at) }}</td>@for (k of catOrder; track k) { <td class="num">{{ b.counts[k] ?? 0 }}</td> }<td class="num">{{ helpAt(i) }}</td></tr> }</tbody>
              </table></div>
            } @else { <sw-activity-chart [reports]="a.reports" [help]="a.help" [height]="210" /> }
          </section>
          <section class="panel card">
            <div class="card-head"><h2><sw-icon name="list-todo" [size]="16" /> What it was about</h2><span class="sub">{{ rangeText() }}</span></div>
            <h3 class="mini">Reports</h3>
            <sw-hbars [data]="reportKinds()" color="var(--sw-lime)" />
            <h3 class="mini">Help requests</h3>
            <sw-hbars [data]="helpKinds()" color="var(--sw-coral)" />
          </section>
        </div>

        <section class="panel card wide">
          <div class="card-head"><h2>When each zone was crowded</h2><span class="sim-badge">Simulated sensors</span></div>
          <sw-crowd-heatmap [series]="a.crowd" [from]="a.since" [bucketSeconds]="a.bucketSeconds" />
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
    .big-legend { display: flex; gap: 16px; flex-wrap: wrap; font-size: 13px; color: var(--sw-text-2); margin: -4px 0 8px; }
    .big-legend span { display: inline-flex; align-items: center; gap: 6px; } .big-legend i { width: 10px; height: 10px; border-radius: 3px; }
    .big-legend b { color: var(--sw-text); }
    h3.mini { margin: 4px 0 8px; font-size: 12px; font-weight: 600; color: var(--sw-text-3); text-transform: uppercase; letter-spacing: .06em; }
    h3.mini:not(:first-of-type) { margin-top: 18px; }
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
    .org { display: grid; grid-template-columns: 1.15fr 1fr 1fr; gap: 14px; margin-bottom: 16px; }
    .card-head h2 { display: flex; align-items: center; gap: 8px; } .card-head h2 sw-icon { color: var(--sw-lime); }
    .ring-row { display: grid; grid-template-columns: 120px 1fr; align-items: center; gap: 18px; position: relative; }
    .ring { width: 120px; height: 120px; } .ring .trk { fill: none; stroke: var(--sw-surface-3); stroke-width: 12; }
    .ring .val { fill: none; stroke: var(--sw-lime); stroke-width: 12; stroke-linecap: round; filter: drop-shadow(0 0 8px rgba(214, 243, 60, .45)); }
    .ring-txt { position: absolute; left: 0; width: 120px; text-align: center; display: flex; flex-direction: column; b { font: 650 24px/1 var(--sw-font-display); } small { font-size: 11px; color: var(--sw-text-3); } }
    .legend-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; font-size: 13px;
      li { display: flex; align-items: center; gap: 8px; } span { flex: 1; color: var(--sw-text-2); } b { font-variant-numeric: tabular-nums; }
      i { width: 9px; height: 9px; border-radius: 50%; background: var(--sw-surface-3); } i.lime { background: var(--sw-lime); } i.blue { background: #6ea0ff; } }
    .imp { margin-top: 14px; display: flex; flex-direction: column; gap: 8px; animation: sw-rise .35s var(--sw-ease); textarea { resize: vertical; font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; }
      .row { display: flex; gap: 8px; } .grow { flex: 1; } }
    .kv { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px;
      div { padding: 12px; border-radius: 16px; background: var(--sw-surface); display: flex; flex-direction: column; gap: 4px; }
      b { font: 650 22px/1.1 var(--sw-font-display); small { font-size: 13px; color: var(--sw-text-3); } }
      .warn { background: rgba(255, 77, 109, .12); b { color: #ff9db0; } } }
    .s { font-size: 12px; }
    @media (max-width: 1300px) { .org { grid-template-columns: 1fr 1fr; } .tix { grid-column: 1 / -1; } }
    @media (max-width: 760px) { .org { grid-template-columns: 1fr; } .ring-row { grid-template-columns: 100px 1fr; } .ring { width: 100px; height: 100px; } .ring-txt { width: 100px; } }
    @media (max-width: 1300px) { .stats { grid-template-columns: repeat(3, 1fr); } .three { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 1000px) { .two, .three { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  readonly ranges = [{ h: 6, label: '6 h' }, { h: 24, label: '24 h' }, { h: 48, label: '48 h' }, { h: 0, label: 'All event' }];
  readonly hours = signal(24);
  readonly rangeText = computed(() => { const a = this.data(); return !a ? '' : a.hours === 0 ? 'whole event' : `last ${a.hours} h`; });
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
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly canImport = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));
  readonly importing = signal(false);
  readonly codes = signal('');
  readonly ticketType = signal('');
  readonly busy = signal(false);
  readonly parsedCodes = computed(() => [...new Set(this.codes().split(/[\s,;]+/).map((c) => c.trim()).filter((c) => c.length >= 6))]);
  readonly ticketPct = computed(() => { const o = this.data()?.organizer; return o && o.ticketsTotal > 0 ? Math.round((o.ticketsVerified / o.ticketsTotal) * 100) : 0; });
  readonly teamCalls = computed<HBarRow[]>(() => Object.entries(this.data()?.organizer?.helpByTeam ?? {}).map(([k, v]) => ({
    key: k, label: REQUESTED_TEAM_LABEL[k as RequestedTeam] ?? k, value: v,
  })).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)));
  readonly staffTotal = computed(() => (this.data()?.teams ?? []).reduce((s, t) => s + t.members, 0));
  readonly onDuty = computed(() => (this.data()?.teams ?? []).reduce((s, t) => s + t.members - t.offDuty, 0));

  readonly totalReports = computed(() => (this.data()?.reports ?? []).reduce((a, b) => a + Object.values(b.counts).reduce((x, y) => x + y, 0), 0));
  readonly totalHelp = computed(() => (this.data()?.help ?? []).reduce((a, b) => a + Object.values(b.counts).reduce((x, y) => x + y, 0), 0));
  readonly agreement = computed(() => { const ai = this.data()?.ai; return ai && ai.agreed + ai.reclassified > 0 ? Math.round((ai.agreed / (ai.agreed + ai.reclassified)) * 100) : null; });
  /** Highlight the three zones that are busiest right now; the rest stay as context lines. */
  readonly resolution = computed<HBarRow[]>(() => (this.data()?.resolution ?? []).map((r) => ({
    key: r.category, label: CATEGORY_LABEL[r.category as keyof typeof CATEGORY_LABEL] ?? r.category,
    value: r.avgMinutes != null ? Math.round(r.avgMinutes) : null, note: `${r.resolved} resolved`,
  })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1)));
  private kinds(buckets: Bucket[] | undefined, labels: Record<string, string>) {
    const sum: Record<string, number> = {};
    for (const b of buckets ?? []) for (const [k, v] of Object.entries(b.counts)) sum[k] = (sum[k] ?? 0) + v;
    const total = Object.values(sum).reduce((a, b) => a + b, 0);
    return Object.entries(sum).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ key: k, label: labels[k] ?? k, value: v, note: `${Math.round((v / total) * 100)}% of all` }));
  }
  readonly reportKinds = computed<HBarRow[]>(() => this.kinds(this.data()?.reports, this.catShort));
  readonly helpKinds = computed<HBarRow[]>(() => this.kinds(this.data()?.help, this.helpShort));
  helpAt(i: number) { const b = this.data()?.help[i]; return b ? Object.values(b.counts).reduce((x, y) => x + y, 0) : 0; }
  slotLabel(at: string) { const d = new Date(at); return (this.data()?.bucketSeconds ?? 0) >= 3600 && (this.data()?.hours ?? 0) !== 6 ? d.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : hhmm(at); }
  readonly hotspots = computed<HBarRow[]>(() => (this.data()?.zoneRanking ?? []).filter((z) => z.reports > 0).slice(0, 8).map((z) => ({ key: z.zoneId, label: z.name, value: z.reports })));

  constructor() {
    effect(() => { this.hours(); this.store.reportsVersion(); this.store.helpVersion(); untracked(() => this.load()); });
  }

  async importCodes() {
    const fid = this.store.festivalId();
    if (!fid || !this.parsedCodes().length) return;
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.api.importTickets(fid, this.parsedCodes(), this.ticketType().trim() || null));
      this.toast.success(`${r.imported} ticket codes imported`, r.skipped ? `${r.skipped} were already imported` : undefined);
      this.codes.set(''); this.importing.set(false);
      await this.load();
    } catch (e) { this.toast.error('Import failed', errorMessage(e)); }
    finally { this.busy.set(false); }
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
