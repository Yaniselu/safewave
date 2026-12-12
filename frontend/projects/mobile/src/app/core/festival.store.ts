import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NativeService } from './native.service';
import { firstValueFrom } from 'rxjs';
import {
  AlertView, ApiService, AuthService, ClosureView, Evacuation, MapBundle, NoticeLevel, NotificationView, RealtimeService, ToastService,
  ZoneAttention, ZoneCrowd, TicketView } from '@sw/shared';

/** Participant-side state for the selected festival, kept live over WebSocket. */
@Injectable({ providedIn: 'root' })
export class FestivalStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly device = inject(NativeService);
  private readonly router = inject(Router);

  readonly bundle = signal<MapBundle | null>(null);
  readonly crowd = signal<ZoneCrowd[]>([]);
  readonly attention = signal<ZoneAttention[]>([]);
  readonly alerts = signal<AlertView[]>([]);
  readonly unread = signal(0);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly lastNotification = signal<NotificationView | null>(null);
  /** Areas and walkways closed by the organisers: drawn on the map and avoided by every route. */
  readonly closures = signal<ClosureView[]>([]);
  /** Festival-wide banner (e.g. "Gates open 30 min late"). */
  readonly notice = signal<{ text: string; level: NoticeLevel } | null>(null);
  readonly evacuation = signal<Evacuation>({ active: false, message: null, startedAt: null });
  /** Tickets this account verified (any festival). */
  readonly tickets = signal<TicketView[]>([]);
  readonly ticket = computed(() => this.tickets().find((t) => t.festivalId === this.festivalId()) ?? null);
  private loadedFor: string | null = null;
  private wired = false;

  readonly festival = computed(() => this.bundle()?.festival ?? null);
  readonly festivalId = computed(() => this.auth.user()?.selectedFestivalId ?? null);
  readonly zones = computed(() => this.bundle()?.zones ?? []);
  readonly crowdByZone = computed(() => new Map(this.crowd().map((c) => [c.zoneId, c])));
  readonly ranked = computed(() =>
    this.zones().map((z) => ({ zone: z, crowd: this.crowdByZone().get(z.id) })).filter((x) => !!x.crowd)
      .sort((a, b) => b.crowd!.densityPct - a.crowd!.densityPct));

  async ensureLoaded(force = false) {
    const fid = this.festivalId();
    if (!fid || (!force && this.loadedFor === fid && this.bundle())) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const [bundle, alerts, unread] = await Promise.all([
        firstValueFrom(this.api.map(fid)),
        firstValueFrom(this.api.activeAlerts(fid)),
        firstValueFrom(this.api.unreadCount()),
      ]);
      firstValueFrom(this.api.myTickets()).then((t) => this.tickets.set(t)).catch(() => undefined);
      this.bundle.set(bundle);
      this.closures.set(bundle.closures ?? []);
      this.notice.set(bundle.festival.notice ? { text: bundle.festival.notice, level: bundle.festival.noticeLevel ?? 'INFO' } : null);
      this.setEvacuation(bundle.festival.evacuation ?? { active: false, message: null, startedAt: null });
      this.crowd.set(bundle.crowd);
      this.attention.set(bundle.attention);
      this.alerts.set(alerts);
      this.unread.set(unread.count);
      this.loadedFor = fid;
      this.connect(fid);
    } catch {
      this.error.set('Could not load the festival. Check your connection.');
    } finally {
      this.loading.set(false);
    }
  }

  private connect(fid: string) {
    this.realtime.connect();
    this.realtime.unwatchAll();
    this.realtime.watchFestival(fid, false);
    if (this.wired) return;
    this.wired = true;
    this.realtime.on<ZoneCrowd[]>('crowd.updated').subscribe((e) => this.crowd.set(e.data));
    this.realtime.on<AlertView>('alert.published').subscribe((e) => {
      this.alerts.update((l) => [e.data, ...l.filter((a) => a.id !== e.data.id)]);
      this.toast.show('alert', e.data.title, e.data.message, 8000);
      if (e.data.priority === 'CRITICAL') this.device.error(); else this.device.warning();
      this.systemNotify(`alert:${e.data.id}`, e.data.title, e.data.message);
    });
    this.realtime.on<AlertView>('alert.expired').subscribe((e) => this.alerts.update((l) => l.filter((a) => a.id !== e.data.id)));
    this.realtime.on<NotificationView>('notification').subscribe((e) => {
      this.unread.update((n) => n + 1);
      this.lastNotification.set(e.data);
      this.toast.show(e.data.kind === 'HELP_UPDATE' ? 'success' : 'info', e.data.title, e.data.body, 6500);
      this.device.tap();
      this.systemNotify(`note:${e.data.id}`, e.data.title, e.data.body);
    });
    this.realtime.on('demo.reset').subscribe(() => this.ensureLoaded(true));
    // Anything sent while the socket was down (tunnel, app in background) is reloaded on reconnect.
    this.realtime.reconnected.subscribe(() => this.resync());
    // Alerts also leave the screen on their own once they expire, even without a server event.
    setInterval(() => this.alerts.update((l) => { const now = Date.now(); const k = l.filter((a) => !a.expiresAt || Date.parse(a.expiresAt) > now); return k.length === l.length ? l : k; }), 20_000);
    this.realtime.on<ClosureView>('closure.created').subscribe((e) => {
      this.closures.update((l) => [...l.filter((c) => c.id !== e.data.id), e.data]);
      this.toast.show('alert', `Closed: ${e.data.zoneName ?? 'a walkway'}`, `${e.data.reason}. Routes now go around it.`, 7000);
      this.device.warning();
    });
    this.realtime.on<ClosureView>('closure.ended').subscribe((e) => {
      this.closures.update((l) => l.filter((c) => c.id !== e.data.id));
      this.toast.show('success', `Reopened: ${e.data.zoneName ?? 'walkway'}`, 'You can walk through again.', 5000);
    });
    this.realtime.on<{ notice: string | null; level: NoticeLevel | null }>('festival.notice').subscribe((e) => {
      this.notice.set(e.data.notice ? { text: e.data.notice, level: e.data.level ?? 'INFO' } : null);
      if (e.data.notice) {
        this.toast.show(e.data.level === 'WARNING' ? 'alert' : 'info', 'Festival update', e.data.notice, 8000);
        this.systemNotify('festival-notice', 'Festival update', e.data.notice);
      }
    });
    this.realtime.on<Evacuation>('evacuation').subscribe((e) => this.setEvacuation(e.data));
  }

  /** Evacuation takes over the screen on every phone until the organisers end it. */
  private setEvacuation(e: Evacuation) {
    const was = this.evacuation().active;
    this.evacuation.set(e);
    if (e.active && !was) {
      this.device.error();
      this.device.notify('evacuation', 'Evacuation: follow the exit route', e.message ?? 'Open SAFEWAVE for the way to the nearest exit.');
      this.router.navigateByUrl('/evacuate');
    }
  }

  /** Lock-screen notification, only when the app is in the background (the toast covers the foreground). */
  systemNotify(key: string, title: string, body: string) {
    if (document.visibilityState === 'hidden') this.device.notify(key, title, body);
  }

  /** Quietly reloads live state (alerts, unread count, closures, notice, evacuation) without a loading screen. */
  async resync() {
    const fid = this.festivalId();
    if (!fid) return;
    try {
      const [bundle, alerts, unread] = await Promise.all([
        firstValueFrom(this.api.map(fid)), firstValueFrom(this.api.activeAlerts(fid)), firstValueFrom(this.api.unreadCount()),
      ]);
      this.closures.set(bundle.closures ?? []);
      this.notice.set(bundle.festival.notice ? { text: bundle.festival.notice, level: bundle.festival.noticeLevel ?? 'INFO' } : null);
      this.setEvacuation(bundle.festival.evacuation ?? { active: false, message: null, startedAt: null });
      this.crowd.set(bundle.crowd);
      this.attention.set(bundle.attention);
      this.alerts.set(alerts);
      this.unread.set(unread.count);
    } catch { /* stay on the last known state; the next reconnect tries again */ }
  }

  async refreshAlerts() {
    const fid = this.festivalId();
    if (fid) this.alerts.set(await firstValueFrom(this.api.activeAlerts(fid)));
  }

  reset() {
    this.bundle.set(null);
    this.loadedFor = null;
    this.realtime.disconnect();
    this.wired = false;
  }
}

/** Distance in metres between two coordinates. */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const x = ((b.lng - a.lng) * Math.PI) / 180 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  const y = ((b.lat - a.lat) * Math.PI) / 180;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}
