import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AiStatus, AlertView, ApiService, AuthService, ClosureView, Evacuation, InsightView, MapBundle, NoticeLevel, OpsHelpRequest, OpsReport, Overview,
  RealtimeService, ToastService, ZoneAttention, ZoneCrowd,
} from '@sw/shared';

export interface FeedItem { id: string; kind: 'report' | 'help' | 'insight' | 'alert' | 'system'; title: string; detail: string; severity: string; link: string | null; at: string; }

/**
 * Control-room state for one festival. A single STOMP connection feeds it; pages read the signals
 * and reload their own lists when the matching `version` counter moves.
 */
@Injectable({ providedIn: 'root' })
export class OpsStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  readonly bundle = signal<MapBundle | null>(null);
  readonly crowd = signal<ZoneCrowd[]>([]);
  readonly overview = signal<Overview | null>(null);
  readonly insights = signal<InsightView[]>([]);
  readonly aiStatus = signal<AiStatus | null>(null);
  readonly feed = signal<FeedItem[]>([]);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);
  readonly connection = this.realtime.state;

  /** Bumped on realtime events so pages can refetch exactly what changed. */
  readonly reportsVersion = signal(0);
  readonly helpVersion = signal(0);
  readonly alertsVersion = signal(0);
  readonly teamVersion = signal(0);
  readonly lostFoundVersion = signal(0);
  readonly lineupVersion = signal(0);
  /** Areas and walkways closed right now (drawn on every map, avoided by participant routes). */
  readonly closures = signal<ClosureView[]>([]);
  readonly evacuation = signal<Evacuation>({ active: false, message: null, startedAt: null });
  readonly notice = signal<{ text: string; level: NoticeLevel } | null>(null);
  readonly lastReportEvent = signal<OpsReport | null>(null);

  private loadedFor: string | null = null;
  private wired = false;
  private overviewTimer: ReturnType<typeof setTimeout> | null = null;

  readonly festivalId = computed(() => {
    const u = this.auth.user();
    if (!u) return null;
    if (u.selectedFestivalId && (u.role === 'ADMIN' || u.organizerFestivalIds.includes(u.selectedFestivalId))) return u.selectedFestivalId;
    return u.organizerFestivalIds[0] ?? null;
  });
  readonly festival = computed(() => this.bundle()?.festival ?? null);
  readonly zones = computed(() => this.bundle()?.zones ?? []);
  readonly attention = computed<ZoneAttention[]>(() =>
    (this.overview()?.zones ?? []).map((z) => ({ zoneId: z.zoneId, activeReports: z.activeReports, flagged: z.flagged })));
  readonly openInsights = computed(() => this.insights().filter((i) => i.status === 'OPEN'));
  readonly zoneName = (id: string | null | undefined) => this.zones().find((z) => z.id === id)?.name ?? 'Festival';

  async ensureLoaded(force = false) {
    const fid = this.festivalId();
    if (!fid) { this.error.set('Your account is not assigned to a festival yet.'); return; }
    if (!force && this.loadedFor === fid && this.bundle()) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const [bundle, overview, insights, ai] = await Promise.all([
        firstValueFrom(this.api.map(fid)),
        firstValueFrom(this.api.overview(fid)),
        firstValueFrom(this.api.insights(fid)),
        firstValueFrom(this.api.aiStatus()).catch(() => null),
      ]);
      this.bundle.set(bundle);
      this.crowd.set(bundle.crowd);
      this.closures.set(bundle.closures ?? []);
      this.evacuation.set(bundle.festival.evacuation ?? { active: false, message: null, startedAt: null });
      this.notice.set(bundle.festival.notice ? { text: bundle.festival.notice, level: bundle.festival.noticeLevel ?? 'INFO' } : null);
      this.overview.set(overview);
      this.insights.set(insights);
      this.aiStatus.set(ai);
      if (!this.feed().length || force) this.feed.set(overview.activity.slice(0, 30).map((a, i) => ({
        id: `seed-${i}-${a.refId}`, kind: (a.refType === 'help' ? 'help' : a.refType === 'insight' ? 'insight' : a.refType === 'alert' ? 'alert' : 'report') as FeedItem['kind'],
        title: a.title, detail: a.detail, severity: a.severity, link: a.refType === 'report' ? `/incidents/${a.refId}` : a.refType === 'help' ? '/help' : null, at: a.at,
      })));
      this.loadedFor = fid;
      this.connect(fid);
    } catch {
      this.error.set('Could not load the control room. Check your connection and try again.');
    } finally {
      this.loading.set(false);
    }
  }

  refreshOverviewSoon() {
    if (this.overviewTimer) clearTimeout(this.overviewTimer);
    this.overviewTimer = setTimeout(async () => {
      const fid = this.festivalId();
      if (fid) this.overview.set(await firstValueFrom(this.api.overview(fid)).catch(() => this.overview()));
    }, 500);
  }

  async refreshInsights() {
    const fid = this.festivalId();
    if (fid) this.insights.set(await firstValueFrom(this.api.insights(fid)));
  }

  private pushFeed(item: Omit<FeedItem, 'id'>) {
    this.feed.update((l) => [{ ...item, id: `${item.kind}-${item.at}-${Math.random().toString(36).slice(2, 7)}` }, ...l].slice(0, 60));
  }

  private connect(fid: string) {
    this.realtime.connect();
    this.realtime.unwatchAll();
    this.realtime.watchFestival(fid, true);
    if (this.wired) return;
    this.wired = true;

    this.realtime.on<ZoneCrowd[]>('crowd.updated').subscribe((e) => { this.crowd.set(e.data); this.refreshOverviewSoon(); });

    this.realtime.on<OpsReport>('report.created').subscribe((e) => {
      const r = e.data;
      this.reportsVersion.update((v) => v + 1);
      this.lastReportEvent.set(r);
      this.refreshOverviewSoon();
      this.pushFeed({ kind: 'report', title: `New report · ${r.categoryLabel}`, detail: `${r.zoneName ?? 'Festival'}${r.description ? ' — ' + r.description : ''}`, severity: r.effectivePriority, link: `/incidents/${r.id}`, at: e.at });
      this.toast.show(r.effectivePriority === 'CRITICAL' || r.effectivePriority === 'HIGH' ? 'alert' : 'info', `New report: ${r.categoryLabel}`, r.zoneName ?? undefined);
    });
    this.realtime.on<OpsReport>('report.updated').subscribe((e) => {
      this.reportsVersion.update((v) => v + 1);
      this.lastReportEvent.set(e.data);
      this.refreshOverviewSoon();
    });

    this.realtime.on<OpsHelpRequest>('help.created').subscribe((e) => {
      const h = e.data;
      this.helpVersion.update((v) => v + 1);
      this.refreshOverviewSoon();
      this.pushFeed({ kind: 'help', title: `Help request · ${h.kindLabel}`, detail: `${h.zoneName ?? 'Location unknown'} · ${h.requesterName}`, severity: h.priority, link: '/help', at: e.at });
      this.toast.show('alert', `Help needed: ${h.kindLabel}`, h.zoneName ?? 'Open Help requests to respond.', 9000);
    });
    this.realtime.on('help.updated').subscribe(() => { this.helpVersion.update((v) => v + 1); this.refreshOverviewSoon(); });

    this.realtime.on<InsightView>('insight.created', 'insight.updated').subscribe((e) => {
      const i = e.data;
      this.insights.update((l) => [i, ...l.filter((x) => x.id !== i.id)]);
      this.refreshOverviewSoon();
      if (e.type === 'insight.created') {
        this.pushFeed({ kind: 'insight', title: `AI · ${i.title}`, detail: i.summary, severity: i.severity, link: null, at: e.at });
        if (i.kind !== 'DUPLICATE_CLUSTER') this.toast.show('alert', `AI attention: ${i.title}`, 'Suggestion only — a person decides what to do.', 9000);
      }
    });

    this.realtime.on<AlertView>('alert.published').subscribe((e) => {
      const seen = this.feed().some((f) => f.kind === 'alert' && f.title.endsWith(e.data.title) && Math.abs(Date.parse(f.at) - Date.parse(e.at)) < 3000);
      this.alertsVersion.update((v) => v + 1);
      if (!seen) this.pushFeed({ kind: 'alert', title: `Alert published · ${e.data.title}`, detail: e.data.message, severity: e.data.priority, link: '/alerts', at: e.at });
    });
    this.realtime.on('alert.expired').subscribe(() => this.alertsVersion.update((v) => v + 1));
    this.realtime.on('team.updated', 'member.updated', 'intervention.updated').subscribe(() => { this.teamVersion.update((v) => v + 1); this.refreshOverviewSoon(); });
    this.realtime.on('lostfound.created', 'lostfound.updated').subscribe(() => this.lostFoundVersion.update((v) => v + 1));
    this.realtime.on('lineup.updated', 'lineup.removed').subscribe(() => this.lineupVersion.update((v) => v + 1));
    this.realtime.on<ClosureView>('closure.created').subscribe((e) => this.closures.update((l) => [...l.filter((c) => c.id !== e.data.id), e.data]));
    this.realtime.on<ClosureView>('closure.ended').subscribe((e) => this.closures.update((l) => l.filter((c) => c.id !== e.data.id)));
    this.realtime.on<Evacuation>('evacuation').subscribe((e) => this.evacuation.set(e.data));
    this.realtime.on<{ notice: string | null; level: NoticeLevel | null }>('festival.notice')
      .subscribe((e) => this.notice.set(e.data.notice ? { text: e.data.notice, level: e.data.level ?? 'INFO' } : null));
    this.realtime.on('demo.reset').subscribe(() => {
      this.toast.info('Demo data reset', 'The simulation was restarted.');
      this.ensureLoaded(true);
      [this.reportsVersion, this.helpVersion, this.alertsVersion, this.teamVersion, this.lostFoundVersion, this.lineupVersion].forEach((s) => s.update((v) => v + 1));
    });
  }

  reset() {
    this.bundle.set(null);
    this.overview.set(null);
    this.feed.set([]);
    this.loadedFor = null;
    this.realtime.disconnect();
    this.wired = false;
  }
}
