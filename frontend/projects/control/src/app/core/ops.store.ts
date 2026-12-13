import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  AiStatus, AlertView, ApiService, AuthService, ClosureView, Evacuation, InsightView, LostFoundItem, MapBundle, NoticeLevel, NotificationView, OpsHelpRequest, OpsReport, OpsScope, Overview,
  RealtimeService, ToastService, ZoneAttention, ZoneCrowd,
} from '@sw/shared';

export interface FeedItem { id: string; kind: 'report' | 'help' | 'insight' | 'alert' | 'system' | 'lostfound' | 'safety' | 'notification'; title: string; detail: string; severity: string; link: string | null; at: string; }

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
  private readonly router = inject(Router);

  readonly bundle = signal<MapBundle | null>(null);
  /** What this person may see. Null until loaded; the server enforces it on every call anyway. */
  readonly scope = signal<OpsScope | null>(null);
  /** Management (Command Center, managers, admins) sees the whole festival. */
  readonly full = computed(() => this.scope()?.full ?? false);
  readonly scopeLabel = computed(() => {
    const s = this.scope();
    if (!s) return '';
    if (s.full) return 'Management · full view';
    const names: Record<string, string> = { MEDICAL: 'Medical', SECURITY: 'Security', OPERATIONS: 'Crowd operations', INFO: 'Info & lost and found' };
    return s.teams.map((t) => names[t] ?? t).join(' + ') + ' team view';
  });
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

  /** Notification centre: everything newer than `seenAt` counts as unread (kept per browser). */
  readonly seenAt = signal<number>(Number(localStorage.getItem('sw.ctl.seenAt')) || Date.now());
  readonly unread = computed(() => this.feed().filter((f) => Date.parse(f.at) > this.seenAt()).length);
  /** Desktop notifications and a short sound for urgent events while this tab is in the background. */
  readonly desktop = signal(localStorage.getItem('sw.ctl.desktop') === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted');
  readonly sound = signal(localStorage.getItem('sw.ctl.sound') !== '0');
  private audio: AudioContext | null = null;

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

  private inflight: Promise<void> | null = null;

  /** Loads (once) everything the control room needs; concurrent callers share the same load. */
  ensureLoaded(force = false): Promise<void> {
    if (this.inflight && !force) return this.inflight;
    const p = this.load(force).finally(() => { if (this.inflight === p) this.inflight = null; });
    this.inflight = p;
    return p;
  }

  private async load(force: boolean) {
    const fid = this.festivalId();
    if (!fid) { this.error.set('Your account is not assigned to a festival yet.'); return; }
    if (!force && this.loadedFor === fid && this.bundle()) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const scope = await firstValueFrom(this.api.opsScope(fid));
      this.scope.set(scope);
      const [bundle, overview, insights, ai] = await Promise.all([
        firstValueFrom(this.api.map(fid)),
        firstValueFrom(this.api.overview(fid)),
        scope.insights ? firstValueFrom(this.api.insights(fid)) : Promise.resolve([] as InsightView[]),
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
      this.connect(fid, scope.topics);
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
    if (fid && this.scope()?.insights) this.insights.set(await firstValueFrom(this.api.insights(fid)));
  }

  markAllSeen() {
    const t = Date.now();
    this.seenAt.set(t);
    localStorage.setItem('sw.ctl.seenAt', String(t));
  }

  async setDesktop(on: boolean) {
    if (on && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      on = (await Notification.requestPermission()) === 'granted';
      if (!on) this.toast.error('Notifications blocked', 'Allow notifications for this site in the browser settings.');
    }
    this.desktop.set(on);
    localStorage.setItem('sw.ctl.desktop', on ? '1' : '0');
  }

  setSound(on: boolean) {
    this.sound.set(on);
    localStorage.setItem('sw.ctl.sound', on ? '1' : '0');
    if (on) this.beep(false);
  }

  private pushFeed(item: Omit<FeedItem, 'id'>, urgent = false) {
    this.feed.update((l) => [{ ...item, id: `${item.kind}-${item.at}-${Math.random().toString(36).slice(2, 7)}` }, ...l].slice(0, 80));
    if (urgent && this.sound()) this.beep(true);
    if (this.desktop() && document.visibilityState === 'hidden' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const n = new Notification(item.title, { body: item.detail.slice(0, 180), tag: item.link ?? item.kind, icon: 'favicon.svg' });
        n.onclick = () => { window.focus(); if (item.link) void this.router.navigateByUrl(item.link); n.close(); };
      } catch { /* some browsers only allow notifications from a service worker */ }
    }
  }

  /** Two short tones (urgent) or one soft tone; generated, so no audio file to load. */
  private beep(urgent: boolean) {
    try {
      this.audio ??= new AudioContext();
      const ctx = this.audio;
      if (ctx.state === 'suspended') void ctx.resume();
      const tones = urgent ? [880, 1175] : [660];
      tones.forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        const t = ctx.currentTime + i * 0.16;
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.15);
      });
    } catch { /* audio is a nice-to-have */ }
  }

  /** After a reconnect: reload what may have changed while the socket was down. */
  private async resync() {
    const fid = this.festivalId();
    if (!fid) return;
    [this.reportsVersion, this.helpVersion, this.alertsVersion, this.teamVersion, this.lostFoundVersion, this.lineupVersion].forEach((v) => v.update((x) => x + 1));
    this.refreshOverviewSoon();
    this.refreshInsights().catch(() => undefined);
    try {
      const b = await firstValueFrom(this.api.map(fid));
      this.crowd.set(b.crowd);
      this.closures.set(b.closures ?? []);
      this.evacuation.set(b.festival.evacuation ?? { active: false, message: null, startedAt: null });
      this.notice.set(b.festival.notice ? { text: b.festival.notice, level: b.festival.noticeLevel ?? 'INFO' } : null);
    } catch { /* keep the last state */ }
  }

  private connect(fid: string, topics: string[]) {
    this.realtime.connect();
    this.realtime.unwatchAll();
    this.realtime.watchFestival(fid, topics);
    if (this.wired) return;
    this.wired = true;

    this.realtime.on<ZoneCrowd[]>('crowd.updated').subscribe((e) => { this.crowd.set(e.data); this.refreshOverviewSoon(); });

    this.realtime.on<OpsReport>('report.created').subscribe((e) => {
      const r = e.data;
      this.reportsVersion.update((v) => v + 1);
      this.lastReportEvent.set(r);
      this.refreshOverviewSoon();
      this.pushFeed({ kind: 'report', title: `New report · ${r.categoryLabel}`, detail: `${r.zoneName ?? 'Festival'}${r.description ? ' — ' + r.description : ''}`, severity: r.effectivePriority, link: `/incidents/${r.id}`, at: e.at }, r.effectivePriority === 'CRITICAL' || r.effectivePriority === 'HIGH');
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
      this.pushFeed({ kind: 'help', title: `Help request · ${h.kindLabel}`, detail: `${h.zoneName ?? 'Location unknown'} · ${h.requesterName}`, severity: h.priority, link: '/help', at: e.at }, true);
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
    this.realtime.on<AlertView>('alert.expired').subscribe((e) => {
      this.alertsVersion.update((v) => v + 1);
      this.pushFeed({ kind: 'alert', title: `Alert ended · ${e.data.title}`, detail: e.data.zoneName ?? 'Whole festival', severity: 'INFO', link: '/alerts', at: e.at });
    });
    this.realtime.on<NotificationView>('notification').subscribe((e) => {
      this.pushFeed({ kind: 'notification', title: e.data.title, detail: e.data.body, severity: 'INFO', link: null, at: e.at }, true);
      this.toast.info(e.data.title, e.data.body);
    });
    this.realtime.reconnected.subscribe(() => this.resync());
    this.realtime.on('team.updated', 'member.updated', 'intervention.updated').subscribe(() => { this.teamVersion.update((v) => v + 1); this.refreshOverviewSoon(); });
    this.realtime.on('lostfound.updated').subscribe(() => this.lostFoundVersion.update((v) => v + 1));
    this.realtime.on<LostFoundItem>('lostfound.created').subscribe((e) => {
      this.lostFoundVersion.update((v) => v + 1);
      this.pushFeed({ kind: 'lostfound', title: `${e.data.kind === 'LOST' ? 'Lost' : 'Found'} · ${e.data.title}`, detail: `${e.data.zoneName ?? 'Zone unknown'}${e.data.photoUrl ? ' · with photo' : ''}`, severity: 'INFO', link: '/lost-found', at: e.at });
    });
    this.realtime.on('lineup.updated', 'lineup.removed').subscribe(() => this.lineupVersion.update((v) => v + 1));
    this.realtime.on<ClosureView>('closure.created').subscribe((e) => {
      this.closures.update((l) => [...l.filter((c) => c.id !== e.data.id), e.data]);
      this.pushFeed({ kind: 'safety', title: `Closed · ${e.data.zoneName ?? 'walkway'}`, detail: e.data.reason, severity: 'WARNING', link: '/safety', at: e.at });
    });
    this.realtime.on<ClosureView>('closure.ended').subscribe((e) => {
      this.closures.update((l) => l.filter((c) => c.id !== e.data.id));
      this.pushFeed({ kind: 'safety', title: `Reopened · ${e.data.zoneName ?? 'walkway'}`, detail: 'Participant routes use it again.', severity: 'INFO', link: '/safety', at: e.at });
    });
    this.realtime.on<Evacuation>('evacuation').subscribe((e) => {
      const was = this.evacuation().active;
      this.evacuation.set(e.data);
      if (e.data.active !== was) this.pushFeed({ kind: 'safety', title: e.data.active ? 'EVACUATION STARTED' : 'Evacuation ended', detail: e.data.message ?? '', severity: e.data.active ? 'CRITICAL' : 'INFO', link: '/safety', at: e.at }, e.data.active);
    });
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
    this.scope.set(null);
    this.overview.set(null);
    this.feed.set([]);
    this.loadedFor = null;
    this.realtime.disconnect();
    this.wired = false;
  }
}
