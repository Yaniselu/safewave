import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  Analytics, ApiService, CrowdLegendComponent, FestivalBriefing, Generated, IconComponent, LEVEL_LABEL, NumberTickerComponent,
  OpsHelpRequest, OpsReport, STATUS_LABEL, TimeAgoPipe, ToastService, ZoneAssessment, ZoneForecast, ZoneView, clock, compact, densityColor, errorMessage,
} from '@sw/shared';
import { FestivalMapComponent, MapPin } from '@sw/shared/map';
import { OpsStore } from '../core/ops.store';
import { InsightCardComponent } from '../ui/insight-card.component';
import { PulseChartComponent } from '../charts/pulse-chart.component';
import { ActivityChartComponent } from '../charts/activity-chart.component';
import { ZoneBarsComponent } from '../charts/zone-bars.component';

type LogWindow = 'ALL' | 1 | 6 | 24;
const PAGE = 8;

@Component({
  selector: 'sw-overview',
  imports: [
    FestivalMapComponent, IconComponent, NumberTickerComponent, CrowdLegendComponent, TimeAgoPipe, RouterLink, InsightCardComponent,
    PulseChartComponent, ActivityChartComponent, ZoneBarsComponent,
  ],
  templateUrl: './overview.page.html',
  styleUrl: './overview.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly map = viewChild(FestivalMapComponent);
  private readonly mapCard = viewChild<ElementRef<HTMLElement>>('mapCard');

  readonly reports = signal<OpsReport[]>([]);
  readonly help = signal<OpsHelpRequest[]>([]);
  readonly forecast = signal<ZoneForecast[]>([]);
  readonly analytics = signal<Analytics | null>(null);
  readonly windowHours = signal(6);
  readonly selectedZone = signal<ZoneView | null>(null);
  readonly zoneAi = signal<Generated<ZoneAssessment> | null>(null);
  readonly zoneAiBusy = signal(false);
  readonly briefing = signal<Generated<FestivalBriefing> | null>(null);
  readonly briefingBusy = signal(false);
  readonly signalsTab = signal<'ai' | 'feed'>('ai');
  readonly logWindow = signal<LogWindow>('ALL');
  readonly logReports = signal<OpsReport[] | null>(null);
  readonly logPage = signal(0);
  readonly levelLabel = LEVEL_LABEL;
  readonly statusLabel = STATUS_LABEL;
  readonly color = densityColor;
  readonly compact = compact;
  readonly clock = clock;
  readonly windows: [LogWindow, string][] = [['ALL', 'All'], [1, '1H'], [6, '6H'], [24, '24H']];
  readonly ruler = Array.from({ length: 41 }, (_, i) => i * 2.5);

  readonly kpis = computed(() => this.store.overview()?.kpis ?? null);
  readonly zones = computed(() => [...(this.store.overview()?.zones ?? [])].sort((a, b) => b.densityPct - a.densityPct));
  readonly weights = computed(() => Object.fromEntries(this.zones().map((z) => [z.zoneId, z.capacity])));
  readonly occupancy = computed(() => { const k = this.kpis(); return k && k.capacityTotal ? Math.round((k.attendanceEstimate / k.capacityTotal) * 100) : 0; });
  /** People-weighted 5-minute trend across zones, in density points. */
  readonly crowdTrend = computed(() => {
    const z = this.zones();
    const people = z.reduce((a, r) => a + r.peopleEstimate, 0);
    if (!people) return 0;
    return Math.round((z.reduce((a, r) => a + r.trend * r.peopleEstimate, 0) / people) * 10) / 10;
  });
  readonly levelCounts = computed(() => {
    const c = { LOW: 0, MEDIUM: 0, HIGH: 0 };
    this.zones().forEach((z) => c[z.level]++);
    return c;
  });
  readonly signalShare = computed(() => {
    const a = this.analytics();
    const sum = (bs: Analytics['reports']) => bs.reduce((t, b) => t + Object.values(b.counts).reduce((x, y) => x + y, 0), 0);
    const r = a ? sum(a.reports) : 0, h = a ? sum(a.help) : 0;
    const t = r + h;
    return { reports: r, help: h, rPct: t ? Math.round((r / t) * 100) : 0, hPct: t ? Math.round((h / t) * 100) : 0 };
  });

  readonly pins = computed<MapPin[]>(() => [
    ...this.reports().filter((r) => r.lat != null && r.lng != null && !r.duplicateOfId)
      .map((r) => ({ id: r.id, lat: r.lat!, lng: r.lng!, kind: 'report' as const, priority: r.effectivePriority, label: r.categoryLabel })),
    ...this.help().filter((h) => h.lat != null && h.lng != null && h.status !== 'RESOLVED')
      .map((h) => ({ id: h.id, lat: h.lat!, lng: h.lng!, kind: 'help' as const, priority: h.priority, label: h.kindLabel })),
  ]);

  /** The zone in the focus card: the one picked on the map/pie, otherwise the highest forecast risk. */
  readonly focusId = computed(() => this.selectedZone()?.id
    ?? [...this.forecast()].sort((a, b) => b.riskScore - a.riskScore)[0]?.zoneId
    ?? this.zones()[0]?.zoneId ?? null);
  readonly focusRow = computed(() => this.zones().find((z) => z.zoneId === this.focusId()) ?? null);
  readonly focusForecast = computed(() => this.forecast().find((f) => f.zoneId === this.focusId()) ?? null);
  readonly focusProjected = computed(() => this.focusForecast()?.projectedPct ?? this.focusRow()?.densityPct ?? 0);

  readonly logRows = computed(() => {
    const l = this.logReports() ?? [];
    const start = this.logPage() * PAGE;
    return { rows: l.slice(start, start + PAGE), from: l.length ? start + 1 : 0, to: Math.min(l.length, start + PAGE), total: l.length };
  });

  constructor() {
    effect(() => { this.store.reportsVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => this.loadReports(fid)); });
    effect(() => { this.store.helpVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => this.loadHelp(fid)); });
    effect(() => { this.store.crowd(); const fid = this.store.festivalId(); if (fid) untracked(() => this.loadForecast(fid)); });
    effect(() => {
      this.store.reportsVersion(); this.store.helpVersion(); const h = this.windowHours(); const fid = this.store.festivalId();
      if (fid) untracked(() => this.loadAnalytics(fid, h));
    });
    effect(() => {
      this.store.reportsVersion(); const w = this.logWindow(); const fid = this.store.festivalId();
      if (fid) untracked(() => this.loadLog(fid, w));
    });
    // Crowd history moves continuously: refresh the time series once a minute.
    const timer = setInterval(() => { const fid = this.store.festivalId(); if (fid) this.loadAnalytics(fid, this.windowHours()); }, 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private async loadReports(fid: string) {
    this.reports.set(await firstValueFrom(this.api.opsReports(fid, { status: 'OPEN' })).then(async (open) => {
      const prog = await firstValueFrom(this.api.opsReports(fid, { status: 'IN_PROGRESS' }));
      return [...open, ...prog];
    }).catch(() => this.reports()));
  }
  private async loadHelp(fid: string) { this.help.set(await firstValueFrom(this.api.opsHelp(fid)).catch(() => this.help())); }
  private async loadForecast(fid: string) { this.forecast.set(await firstValueFrom(this.api.forecast(fid)).catch(() => this.forecast())); }
  private async loadAnalytics(fid: string, hours: number) {
    this.analytics.set(await firstValueFrom(this.api.analytics(fid, hours)).catch(() => this.analytics()));
  }
  private async loadLog(fid: string, w: LogWindow) {
    const list = await firstValueFrom(this.api.opsReports(fid, { hours: w === 'ALL' ? 48 : w })).catch(() => null);
    if (list) {
      this.logReports.set([...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      const pages = Math.max(1, Math.ceil(list.length / PAGE));
      if (this.logPage() >= pages) this.logPage.set(pages - 1);
    } else if (!this.logReports()) {
      this.logReports.set([]);
    }
  }

  setLogWindow(w: LogWindow) { this.logPage.set(0); this.logWindow.set(w); }
  pageBy(d: number) {
    const pages = Math.max(1, Math.ceil(this.logRows().total / PAGE));
    this.logPage.set(Math.max(0, Math.min(pages - 1, this.logPage() + d)));
  }

  selectZone(z: ZoneView | null) {
    this.selectedZone.set(z);
    this.zoneAi.set(null);
    if (z) this.map()?.flyToZone(z.id);
    else this.map()?.recenter();
  }
  selectZoneById(id: string | null) { this.selectZone(id ? this.store.zones().find((z) => z.id === id) ?? null : null); }

  /** "Locate" from the incident log: focus the zone and bring the map into view. */
  locate(r: OpsReport) {
    if (r.zoneId) this.selectZoneById(r.zoneId);
    this.mapCard()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  openPin(p: MapPin) { this.router.navigate(p.kind === 'report' ? ['/incidents', p.id] : ['/help'], p.kind === 'help' ? { queryParams: { id: p.id } } : {}); }

  async analyzeZone() {
    const id = this.focusId(); const fid = this.store.festivalId();
    if (!id || !fid) return;
    this.zoneAiBusy.set(true);
    try { this.zoneAi.set(await firstValueFrom(this.api.zoneSummary(fid, id))); }
    catch (e) { this.toast.error('AI summary unavailable', errorMessage(e)); }
    finally { this.zoneAiBusy.set(false); }
  }

  async loadBriefing() {
    const fid = this.store.festivalId();
    if (!fid) return;
    this.briefingBusy.set(true);
    try { this.briefing.set(await firstValueFrom(this.api.briefing(fid))); }
    catch (e) { this.toast.error('Briefing unavailable', errorMessage(e)); }
    finally { this.briefingBusy.set(false); }
  }

  draftAlert() {
    const id = this.focusId();
    if (id) this.router.navigate(['/alerts'], { queryParams: { zone: id, draft: 1 } });
  }

  zoneIcon(kind: string | undefined) {
    return ({ STAGE: 'music', BEACH: 'umbrella', ENTRANCE: 'ticket', CAMPING: 'tent', FOOD: 'utensils', CHILL: 'moon', SERVICE: 'building2' } as Record<string, string>)[kind ?? ''] ?? 'map-pin';
  }
  trendIcon(t: number) { return t > 1.5 ? 'trending-up' : t < -1.5 ? 'trending-down' : 'minus'; }
  feedIcon(kind: string) { return ({ report: 'triangle-alert', help: 'hand-heart', insight: 'sparkles', alert: 'megaphone', system: 'info' } as Record<string, string>)[kind] ?? 'info'; }
}
