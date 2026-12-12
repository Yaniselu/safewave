import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  ApiService, CrowdLegendComponent, FestivalBriefing, Generated, IconComponent, LEVEL_LABEL, NumberTickerComponent,
  OpsHelpRequest, OpsReport, TimeAgoPipe, ToastService, ZoneAssessment, ZoneForecast, ZoneView, compact, densityColor, errorMessage,
} from '@sw/shared';
import { FestivalMapComponent, MapPin } from '@sw/shared/map';
import { OpsStore } from '../core/ops.store';
import { InsightCardComponent } from '../ui/insight-card.component';

@Component({
  selector: 'sw-overview',
  imports: [FestivalMapComponent, IconComponent, NumberTickerComponent, CrowdLegendComponent, TimeAgoPipe, RouterLink, InsightCardComponent],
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

  readonly reports = signal<OpsReport[]>([]);
  readonly help = signal<OpsHelpRequest[]>([]);
  readonly forecast = signal<ZoneForecast[]>([]);
  readonly selectedZone = signal<ZoneView | null>(null);
  readonly zoneAi = signal<Generated<ZoneAssessment> | null>(null);
  readonly zoneAiBusy = signal(false);
  readonly briefing = signal<Generated<FestivalBriefing> | null>(null);
  readonly briefingBusy = signal(false);
  readonly levelLabel = LEVEL_LABEL;
  readonly color = densityColor;
  readonly compact = compact;

  readonly kpis = computed(() => this.store.overview()?.kpis ?? null);
  readonly zones = computed(() => [...(this.store.overview()?.zones ?? [])].sort((a, b) => b.densityPct - a.densityPct));
  readonly selectedRow = computed(() => this.zones().find((z) => z.zoneId === this.selectedZone()?.id) ?? null);
  readonly occupancy = computed(() => { const k = this.kpis(); return k && k.capacityTotal ? Math.round((k.attendanceEstimate / k.capacityTotal) * 100) : 0; });
  readonly pins = computed<MapPin[]>(() => [
    ...this.reports().filter((r) => r.lat != null && r.lng != null && !r.duplicateOfId)
      .map((r) => ({ id: r.id, lat: r.lat!, lng: r.lng!, kind: 'report' as const, priority: r.effectivePriority, label: r.categoryLabel })),
    ...this.help().filter((h) => h.lat != null && h.lng != null && h.status !== 'RESOLVED')
      .map((h) => ({ id: h.id, lat: h.lat!, lng: h.lng!, kind: 'help' as const, priority: h.priority, label: h.kindLabel })),
  ]);
  readonly risky = computed(() => [...this.forecast()].sort((a, b) => b.riskScore - a.riskScore).slice(0, 4));

  constructor() {
    effect(() => { this.store.reportsVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => this.loadReports(fid)); });
    effect(() => { this.store.helpVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => this.loadHelp(fid)); });
    effect(() => { this.store.crowd(); const fid = this.store.festivalId(); if (fid) untracked(() => this.loadForecast(fid)); });
  }

  private async loadReports(fid: string) {
    this.reports.set(await firstValueFrom(this.api.opsReports(fid, { status: 'OPEN' })).then(async (open) => {
      const prog = await firstValueFrom(this.api.opsReports(fid, { status: 'IN_PROGRESS' }));
      return [...open, ...prog];
    }).catch(() => this.reports()));
  }
  private async loadHelp(fid: string) { this.help.set(await firstValueFrom(this.api.opsHelp(fid)).catch(() => this.help())); }
  private async loadForecast(fid: string) { this.forecast.set(await firstValueFrom(this.api.forecast(fid)).catch(() => this.forecast())); }

  selectZone(z: ZoneView | null) {
    this.selectedZone.set(z);
    this.zoneAi.set(null);
    if (z) this.map()?.flyToZone(z.id);
    else this.map()?.recenter();
  }
  selectZoneById(id: string) { this.selectZone(this.store.zones().find((z) => z.id === id) ?? null); }

  openPin(p: MapPin) { this.router.navigate(p.kind === 'report' ? ['/incidents', p.id] : ['/help'], p.kind === 'help' ? { queryParams: { id: p.id } } : {}); }

  async analyzeZone() {
    const z = this.selectedZone(); const fid = this.store.festivalId();
    if (!z || !fid) return;
    this.zoneAiBusy.set(true);
    try { this.zoneAi.set(await firstValueFrom(this.api.zoneSummary(fid, z.id))); }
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
    const z = this.selectedZone();
    if (z) this.router.navigate(['/alerts'], { queryParams: { zone: z.id, draft: 1 } });
  }

  trendIcon(t: number) { return t > 1.5 ? 'trending-up' : t < -1.5 ? 'trending-down' : 'minus'; }
  feedIcon(kind: string) { return ({ report: 'triangle-alert', help: 'hand-heart', insight: 'sparkles', alert: 'megaphone', system: 'info' } as Record<string, string>)[kind] ?? 'info'; }
}
