import { Injectable, computed, inject, signal } from '@angular/core';
import { NativeService } from './native.service';
import { firstValueFrom } from 'rxjs';
import {
  AlertView, ApiService, AuthService, MapBundle, NotificationView, RealtimeService, ToastService, ZoneAttention, ZoneCrowd, TicketView } from '@sw/shared';

/** Participant-side state for the selected festival, kept live over WebSocket. */
@Injectable({ providedIn: 'root' })
export class FestivalStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly device = inject(NativeService);

  readonly bundle = signal<MapBundle | null>(null);
  readonly crowd = signal<ZoneCrowd[]>([]);
  readonly attention = signal<ZoneAttention[]>([]);
  readonly alerts = signal<AlertView[]>([]);
  readonly unread = signal(0);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly lastNotification = signal<NotificationView | null>(null);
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
  }

  /** Lock-screen notification, only when the app is in the background (the toast covers the foreground). */
  systemNotify(key: string, title: string, body: string) {
    if (document.visibilityState === 'hidden') this.device.notify(key, title, body);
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
