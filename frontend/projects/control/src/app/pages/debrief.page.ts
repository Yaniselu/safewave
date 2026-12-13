import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiService, DebriefView, IconComponent, TimeAgoPipe, ToastService, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

const IMPACT_ORDER: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/**
 * End-of-festival review for the leadership team: the AI reads every incident, help request, lost &
 * found item, alert, closure and piece of feedback and proposes what to change next year.
 * Advice only; nothing is changed or dispatched from here.
 */
@Component({
  selector: 'sw-debrief',
  imports: [IconComponent, TimeAgoPipe, DatePipe],
  template: `
    <div class="page review">
      <div class="page-title">
        <div>
          <p class="eyebrow">End of festival · leadership only</p>
          <h1>Festival review</h1>
          <p>The AI reads every incident, help request, lost &amp; found item, alert, closure and participant rating, then suggests what to change or add next year. It only advises: you decide.</p>
        </div>
        <div class="actions no-print">
          @if (view()?.state === 'READY' || view()?.debrief) {
            <button class="btn" (click)="print()"><sw-icon name="printer" [size]="15" /> Print / PDF</button>
          }
          <button class="btn primary" (click)="generate()" [disabled]="generating() || starting()">
            <sw-icon [name]="view()?.debrief ? 'refresh-cw' : 'sparkles'" [size]="15" />
            {{ generating() ? 'Generating…' : view()?.debrief ? 'Regenerate' : 'Generate review' }}
          </button>
        </div>
      </div>

      @if (loadError()) {
        <div class="panel empty"><sw-icon name="circle-alert" [size]="26" /><p class="title">{{ loadError() }}</p><button class="btn" (click)="load()">Retry</button></div>
      } @else if (!view()) {
        <div class="panel skeleton" style="height: 180px"></div>
        <div class="grid two"><div class="panel skeleton" style="height: 260px"></div><div class="panel skeleton" style="height: 260px"></div></div>
      } @else {
        @let v = view()!;
        @if (generating()) {
          <section class="panel working" role="status" aria-live="polite">
            <span class="orb"><sw-icon name="sparkles" [size]="20" /></span>
            <div>
              <b>Reading the whole festival…</b>
              <p>Reports, help requests, lost &amp; found, alerts, closures, crowd peaks, team workload and feedback. With Claude this takes up to a minute; you can leave this page and come back.</p>
              <div class="bar"><i [style.width.%]="progress()"></i></div>
            </div>
          </section>
        }
        @if (v.state === 'FAILED' && v.error) {
          <section class="panel warn" role="alert"><sw-icon name="circle-alert" [size]="18" /> {{ v.error }}</section>
        }

        @if (v.debrief; as d) {
          @let data = v.data!;
          <section class="panel hero">
            <span class="ai-label"><sw-icon name="sparkles" [size]="12" /> {{ providerLabel(v.provider) }}{{ v.fallback ? ' · fallback' : '' }} · generated {{ v.generatedAt | ago }}</span>
            <h2>{{ d.headline }}</h2>
            <p class="sum">{{ d.summary }}</p>
            <p class="meta">{{ data.festival }} · {{ data.location }} · {{ data.startsAt | date: 'd MMM' }} – {{ data.endsAt | date: 'd MMM y' }}
              @if (!data.festivalEnded) { · <b class="live">festival still running: partial data</b> }</p>
          </section>

          <section class="kpis" aria-label="Key numbers">
            <div class="panel kpi"><span class="l">Reports</span><b>{{ data.reports.total }}</b>
              <small>{{ pct(data.reports.resolved + data.reports.dismissed, data.reports.total) }}% closed · {{ data.reports.avgResolutionMin ?? '—' }} min avg</small></div>
            <div class="panel kpi"><span class="l">Help requests</span><b>{{ data.help.total }}</b>
              <small>{{ data.help.avgResolutionMin ?? '—' }} min avg · {{ data.help.slowerThan10Min }} over 10 min</small></div>
            <div class="panel kpi"><span class="l">Lost &amp; found</span><b>{{ data.lostFound.lost + data.lostFound.found }}</b>
              <small>{{ pct(data.lostFound.reunited, data.lostFound.lost) }}% of lost items reunited</small></div>
            <div class="panel kpi"><span class="l">Participant rating</span><b>{{ data.feedback.avgRating ?? '—' }}<i>/5</i></b>
              <small>safety {{ data.feedback.avgSafetyRating ?? '—' }}/5 · {{ data.feedback.responses }} ratings</small></div>
            <div class="panel kpi"><span class="l">Alerts · closures</span><b>{{ data.safety.alerts }} · {{ data.safety.closures }}</b>
              <small>{{ data.safety.criticalAlerts }} critical · {{ data.safety.evacuations }} evacuations</small></div>
          </section>

          <div class="grid two">
            <section class="panel card list good">
              <div class="card-head"><h2><sw-icon name="thumbs-up" [size]="16" /> What went well</h2></div>
              <ul>@for (f of d.wentWell; track $index) { <li><b>{{ f.title }}</b><p>{{ f.detail }}</p></li> }
                @empty { <li class="faint">Nothing stood out.</li> }</ul>
            </section>
            <section class="panel card list bad">
              <div class="card-head"><h2><sw-icon name="triangle-alert" [size]="16" /> Problems &amp; risks</h2></div>
              <ul>@for (f of d.problems; track $index) { <li><b>{{ f.title }}</b><p>{{ f.detail }}</p></li> }
                @empty { <li class="faint">No problems recorded.</li> }</ul>
            </section>
          </div>

          <section class="panel card">
            <div class="card-head"><h2><sw-icon name="lightbulb" [size]="16" /> What to change next year</h2><span class="chip">{{ d.recommendations.length }} recommendations</span></div>
            <ol class="recs">
              @for (r of recs(); track $index) {
                <li>
                  <span class="n">{{ $index + 1 }}</span>
                  <div class="rb">
                    <div class="rt"><b>{{ r.title }}</b>
                      <span class="tag area">{{ r.area }}</span>
                      <span class="tag" [attr.data-l]="r.impact">Impact {{ lower(r.impact) }}</span>
                      <span class="tag effort">Effort {{ lower(r.effort) }}</span></div>
                    <p>{{ r.why }}</p>
                  </div>
                </li>
              }
            </ol>
          </section>

          @if (d.addNextYear.length) {
            <section class="panel card">
              <div class="card-head"><h2><sw-icon name="plus" [size]="16" /> Worth adding next year</h2></div>
              <ul class="adds">@for (a of d.addNextYear; track $index) { <li>{{ a }}</li> }</ul>
            </section>
          }

          <div class="grid two">
            <section class="panel card">
              <div class="card-head"><h2><sw-icon name="map-pin" [size]="16" /> Zones</h2><span class="faint small">reports · help · peak density</span></div>
              <div class="zones">
                @for (z of zoneRows(); track z.zone) {
                  <div class="zr">
                    <div class="zt"><b>{{ z.zone }}</b><span class="faint">{{ z.reports }} · {{ z.helpRequests }} · {{ z.peakDensityPct }}%</span></div>
                    <div class="dens" [attr.aria-label]="'Peak density ' + z.peakDensityPct + '%'"><i [style.width.%]="z.peakDensityPct" [class.hot]="z.peakDensityPct >= 85"></i></div>
                    @if (z.note) { <p>{{ z.note }}</p> }
                  </div>
                }
              </div>
            </section>
            <section class="panel card">
              <div class="card-head"><h2><sw-icon name="clock" [size]="16" /> Busiest hours</h2><span class="faint small">reports + help requests</span></div>
              @if (topHours().length) {
                <div class="hours" role="table" aria-label="Busiest hours">
                  @for (h of topHours(); track h.hour) {
                    <div class="hr" role="row" [title]="h.reports + ' reports, ' + h.help + ' help requests'">
                      <span role="cell">{{ h.hour }}</span>
                      <span class="hb" role="cell"><i [style.width.%]="h.w"></i></span>
                      <b role="cell">{{ h.reports + h.help }}</b>
                    </div>
                  }
                </div>
              } @else { <p class="faint">No activity recorded yet.</p> }

              <div class="card-head sub"><h2><sw-icon name="users" [size]="16" /> Teams</h2></div>
              <ul class="teams">@for (t of d.teams; track $index) { <li><b>{{ t.name }}</b> {{ t.note }}</li> }</ul>
            </section>
          </div>

          @if (d.dataCaveats.length) {
            <section class="panel card caveats">
              <div class="card-head"><h2><sw-icon name="info" [size]="16" /> About this data</h2></div>
              <ul>@for (c of d.dataCaveats; track $index) { <li>{{ c }}</li> }</ul>
              <p class="faint small">AI suggestions only. They are based on SafeWave records and may miss things that were never reported. Participant names are never sent to the AI.</p>
            </section>
          }
        } @else if (!generating()) {
          <section class="panel empty start">
            <span class="orb"><sw-icon name="clipboard-list" [size]="22" /></span>
            <p class="title">No review yet</p>
            <p>Generate it at the end of the festival (or any time for a partial review). It covers incidents, help requests, lost &amp; found, alerts, closures, crowd peaks, team workload and participant feedback.</p>
            <button class="btn primary" (click)="generate()" [disabled]="starting()"><sw-icon name="sparkles" [size]="15" /> Generate review</button>
          </section>
        }
      }
    </div>
  `,
  styles: [`
    .review { max-width: 1240px; display: flex; flex-direction: column; gap: 16px; }
    .page-title p:not(.eyebrow) { max-width: 760px; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .grid.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .working { display: flex; gap: 16px; align-items: flex-start; padding: 20px; }
    .working b { font-size: 15px; } .working p { color: var(--sw-text-2); font-size: 13.5px; margin: 4px 0 12px; }
    .orb { width: 44px; height: 44px; border-radius: 50%; flex: none; display: grid; place-items: center; background: rgba(214, 255, 79, .14); color: var(--sw-lime); }
    .bar { height: 6px; border-radius: 3px; background: var(--sw-surface-3); overflow: hidden; max-width: 520px; }
    .bar i { display: block; height: 100%; background: var(--sw-lime); border-radius: 3px; transition: width .8s var(--sw-ease); }
    .warn { display: flex; gap: 10px; align-items: center; padding: 14px 18px; color: #ffb4c0; border-color: rgba(255, 77, 109, .35); }
    .hero { padding: 24px; }
    .hero h2 { font-size: 24px; font-weight: 600; letter-spacing: -0.02em; margin: 10px 0 8px; line-height: 1.25; }
    .sum { font-size: 15px; line-height: 1.6; color: var(--sw-text); max-width: 900px; }
    .meta { margin-top: 12px; font-size: 12.5px; color: var(--sw-text-3); } .live { color: var(--sw-amber, #ffc552); font-weight: 560; }
    .kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
    .kpi { padding: 16px; display: flex; flex-direction: column; gap: 4px; }
    .kpi .l { font-size: 12.5px; color: var(--sw-text-2); }
    .kpi b { font-size: 26px; font-weight: 600; letter-spacing: -0.02em; } .kpi b i { font-style: normal; font-size: 14px; color: var(--sw-text-3); }
    .kpi small { font-size: 12px; color: var(--sw-text-3); }
    .list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .list li { padding: 12px 14px 12px 16px; border-radius: 14px; background: var(--sw-surface); border: 1px solid var(--sw-line); position: relative; }
    .list li::before { content: ''; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 2px; }
    .good li::before { background: var(--sw-green, #3ddc84); } .bad li::before { background: var(--sw-coral, #ff7a59); }
    .list li b { font-size: 14px; font-weight: 580; } .list li p { margin-top: 3px; font-size: 13px; color: var(--sw-text-2); line-height: 1.5; }
    .recs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .recs li { display: flex; gap: 14px; padding: 14px; border-radius: 16px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .n { width: 30px; height: 30px; border-radius: 50%; flex: none; display: grid; place-items: center; background: var(--sw-surface-3); font: 600 13px var(--sw-font); }
    .recs li:first-child .n, .recs li:nth-child(2) .n, .recs li:nth-child(3) .n { background: var(--sw-lime); color: var(--sw-accent-ink); }
    .rb { min-width: 0; } .rt { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; } .rt b { font-size: 14.5px; font-weight: 580; margin-right: 4px; }
    .rb p { margin-top: 5px; font-size: 13px; color: var(--sw-text-2); line-height: 1.5; }
    .tag { font-size: 11.5px; padding: 2px 9px; border-radius: 999px; background: var(--sw-surface-3); color: var(--sw-text-2); white-space: nowrap; }
    .tag.area { color: var(--sw-text); }
    .tag[data-l='HIGH'] { background: rgba(255, 122, 89, .16); color: #ffb39f; } .tag[data-l='MEDIUM'] { background: rgba(255, 197, 82, .14); color: #ffd98a; }
    .tag[data-l='LOW'] { background: rgba(61, 220, 132, .12); color: #8ff0b8; }
    .adds, .teams, .caveats ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; line-height: 1.5; }
    .teams b { font-weight: 580; margin-right: 4px; }
    .zones { display: flex; flex-direction: column; gap: 12px; }
    .zt { display: flex; justify-content: space-between; gap: 8px; font-size: 13.5px; } .zt b { font-weight: 560; } .zt span { font-size: 12px; }
    .dens { height: 6px; margin-top: 6px; border-radius: 3px; background: var(--sw-surface-3); overflow: hidden; }
    .dens i { display: block; height: 100%; border-radius: 3px; background: var(--sw-text-3); } .dens i.hot { background: var(--sw-coral, #ff7a59); }
    .zr p { margin-top: 5px; font-size: 12.5px; color: var(--sw-text-2); line-height: 1.45; }
    .hours { display: flex; flex-direction: column; gap: 7px; margin-bottom: 8px; }
    .hr { display: grid; grid-template-columns: 82px minmax(0, 1fr) 34px; gap: 10px; align-items: center; font-size: 12.5px; color: var(--sw-text-2); }
    .hr b { text-align: right; color: var(--sw-text); font-weight: 560; }
    .hb { height: 10px; } .hb i { display: block; height: 100%; min-width: 4px; border-radius: 0 4px 4px 0; background: var(--sw-lime); }
    .card-head.sub { margin-top: 18px; }
    .small { font-size: 12px; }
    .start { padding: 40px 24px; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
    .start p:not(.title) { max-width: 560px; color: var(--sw-text-2); font-size: 13.5px; }
    @media (max-width: 1100px) { .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    @media (max-width: 860px) { .grid.two { grid-template-columns: minmax(0, 1fr); } .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media print {
      .no-print { display: none !important; }
      .review { max-width: none; gap: 10px; }
      .panel, .list li, .recs li { break-inside: avoid; }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DebriefPage {
  private readonly api = inject(ApiService);
  private readonly store = inject(OpsStore);
  private readonly toast = inject(ToastService);
  readonly view = signal<DebriefView | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly starting = signal(false);
  private readonly now = signal(Date.now());
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly generating = computed(() => this.view()?.state === 'GENERATING');
  /** Indeterminate work, shown as an eased bar that approaches (never reaches) the end. */
  readonly progress = computed(() => {
    const s = this.view()?.startedAt;
    if (!s) return 5;
    const sec = Math.max(0, (this.now() - Date.parse(s)) / 1000);
    return Math.min(94, 6 + 88 * (1 - Math.exp(-sec / 22)));
  });
  readonly recs = computed(() => [...(this.view()?.debrief?.recommendations ?? [])]
    .sort((a, b) => (IMPACT_ORDER[a.impact] ?? 3) - (IMPACT_ORDER[b.impact] ?? 3)));
  readonly zoneRows = computed(() => {
    const v = this.view();
    if (!v?.data) return [];
    const notes = new Map((v.debrief?.zones ?? []).map((n) => [n.name, n.note]));
    return [...v.data.zones]
      .sort((a, b) => (Number(notes.has(b.zone)) - Number(notes.has(a.zone))) || (b.reports + 2 * b.helpRequests) - (a.reports + 2 * a.helpRequests))
      .slice(0, 8).map((z) => ({ ...z, note: notes.get(z.zone) ?? null }));
  });
  readonly topHours = computed(() => {
    const hs = [...(this.view()?.data?.hours ?? [])].sort((a, b) => (b.reports + b.help) - (a.reports + a.help)).slice(0, 8);
    const max = Math.max(1, ...hs.map((h) => h.reports + h.help));
    return hs.map((h) => ({ ...h, w: (100 * (h.reports + h.help)) / max }));
  });

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.stopPolling());
  }

  async load() {
    const fid = this.store.festivalId();
    if (!fid) return;
    this.loadError.set(null);
    try {
      this.setView(await firstValueFrom(this.api.debrief(fid)));
    } catch (e) {
      this.loadError.set(errorMessage(e));
    }
  }

  async generate() {
    const fid = this.store.festivalId();
    if (!fid || this.starting()) return;
    this.starting.set(true);
    try {
      this.setView(await firstValueFrom(this.api.generateDebrief(fid)));
    } catch (e) {
      this.toast.error('Could not start the review', errorMessage(e));
    } finally {
      this.starting.set(false);
    }
  }

  print() { window.print(); }

  providerLabel(p: string | null) { return p?.startsWith('claude') ? 'Claude' : 'Rule engine'; }
  pct(a: number, b: number) { return b > 0 ? Math.round((100 * a) / b) : 0; }
  lower(s: string) { return (s ?? '').toLowerCase(); }

  private setView(v: DebriefView) {
    const was = this.view()?.state;
    this.view.set(v);
    if (v.state === 'GENERATING') this.startPolling();
    else {
      this.stopPolling();
      if (was === 'GENERATING' && v.state === 'READY') this.toast.success('Festival review ready', 'Scroll down for the recommendations.');
    }
  }

  private startPolling() {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      this.now.set(Date.now());
      const fid = this.store.festivalId();
      if (!fid) return;
      try { this.setView(await firstValueFrom(this.api.debrief(fid))); } catch { /* keep polling */ }
    }, 2500);
  }

  private stopPolling() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
