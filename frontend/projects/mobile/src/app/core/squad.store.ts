import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, RealtimeService, errorMessage, SquadFriend, SquadLocationEvent, SquadView, ToastService } from '@sw/shared';
import type { MapPerson } from '@sw/shared/map';
import { LocationService } from './location.service';
import { metres } from './festival.store';
import { NativeService } from './native.service';

/** A friend's colour on the map: stable per person, picked from a palette that reads on the dark map. */
const COLORS = ['#7cc4ff', '#ff9ad5', '#ffb36b', '#b59cff', '#5ef0c0', '#ffd84d', '#ff7a7a', '#8be36b'];
/** Minutes until 06:00 festival time (capped at 24 h): the "till 6 am" sharing option. */
export function minutesUntilMorning(): number {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Bucharest' }).formatToParts(new Date());
  const h = Number(parts.find((x) => x.type === 'hour')?.value ?? 0), m = Number(parts.find((x) => x.type === 'minute')?.value ?? 0);
  let mins = (6 * 60 - (h * 60 + m) + 1440) % 1440;
  if (mins < 30) mins += 1440;
  return Math.min(1440, mins);
}

export function friendColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

/** A position older than this is shown faded, as "last seen". */
const STALE_MS = 3 * 60_000;
/** Send at most this often while moving; and at least this often while standing still. */
const SEND_MIN_MS = 4_000;
const SEND_IDLE_MS = 30_000;

/**
 * Your squad: friends you added by code and, while you choose to share, where each of you is.
 * Locations go only to accepted friends, only while sharing is on (with an end time), and only
 * when you are at the festival. Ghost mode stops sharing at once.
 */
@Injectable({ providedIn: 'root' })
export class SquadStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly location = inject(LocationService);
  private readonly native = inject(NativeService);
  private readonly toast = inject(ToastService);

  readonly view = signal<SquadView | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly now = signal(Date.now());
  private wired = false;
  private holdingGps = false;
  private lastSent: { at: number; lat: number; lng: number } | null = null;

  readonly friends = computed(() => this.view()?.friends ?? []);
  readonly sharing = computed(() => {
    const s = this.view()?.sharing;
    return !!s?.active && (!s.until || Date.parse(s.until) > this.now());
  });
  readonly sharingUntil = computed(() => this.view()?.sharing.until ?? null);
  readonly incoming = computed(() => this.view()?.incoming ?? []);
  readonly meetups = computed(() => this.view()?.meetups ?? []);
  readonly visible = computed(() => this.friends().filter((f) => f.position));

  /** Friends and meeting points, ready for the map. */
  readonly people = computed<MapPerson[]>(() => {
    const t = this.now();
    const friends = this.visible().map((f) => ({
      id: f.userId, name: f.name.split(' ')[0], lat: f.position!.lat, lng: f.position!.lng,
      accuracy: f.position!.accuracy, heading: f.position!.heading, color: friendColor(f.userId),
      simulated: f.position!.simulated, stale: t - Date.parse(f.position!.updatedAt) > STALE_MS, kind: 'friend' as const,
    }));
    const meets = this.meetups().map((m) => ({
      id: `meetup:${m.id}`, name: m.label, lat: m.lat, lng: m.lng, accuracy: null, heading: null,
      color: '#d6f33c', simulated: false, stale: false, kind: 'meetup' as const,
    }));
    return [...friends, ...meets];
  });

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), 15_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
    // While sharing: keep GPS on and send our position (throttled) to friends.
    effect(() => {
      const on = this.sharing();
      untracked(() => {
        if (on && !this.holdingGps) { this.holdingGps = true; this.location.startLive(); }
        if (!on && this.holdingGps) { this.holdingGps = false; this.location.stopLive(); this.lastSent = null; }
      });
    });
    effect(() => {
      const p = this.location.position();
      if (!p || !untracked(this.sharing)) return;
      untracked(() => this.send(p));
    });
  }

  async ensureLoaded(force = false) {
    if (!this.auth.user() || (!force && this.view())) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      this.view.set(await firstValueFrom(this.api.squad()));
      this.wire();
    } catch {
      this.error.set('Could not load your squad.');
    } finally {
      this.loading.set(false);
    }
  }

  private wire() {
    if (this.wired) return;
    this.wired = true;
    this.realtime.on<SquadLocationEvent>('squad.location').subscribe((e) => {
      this.view.update((v) => v && ({
        ...v, friends: v.friends.map((f) => (f.userId === e.data.userId ? { ...f, position: e.data.position, sharing: !!e.data.position } : f)),
      }));
    });
    this.realtime.on<{ reason: string }>('squad.changed').subscribe((e) => {
      this.ensureLoaded(true);
      if (e.data.reason === 'request') { this.toast.show('info', 'New friend request', 'Open Squad to accept it.', 5000); this.native.tap(); }
      if (e.data.reason === 'accepted') { this.toast.show('success', 'Friend request accepted', 'You can now see each other while sharing.', 5000); this.native.success(); }
      if (e.data.reason === 'meetup') this.native.tap();
    });
    this.realtime.on('demo.reset').subscribe(() => this.ensureLoaded(true));
    this.realtime.reconnected.subscribe(() => this.ensureLoaded(true));
  }

  private async send(p: { lat: number; lng: number; accuracy?: number | null; heading?: number | null; simulated: boolean }) {
    const t = Date.now();
    const last = this.lastSent;
    if (last) {
      const moved = metres(last, p);
      if (t - last.at < SEND_MIN_MS || (moved < 3 && t - last.at < SEND_IDLE_MS)) return;
    }
    this.lastSent = { at: t, lat: p.lat, lng: p.lng };
    try {
      await firstValueFrom(this.api.sendLocation({ lat: p.lat, lng: p.lng, accuracy: p.accuracy ?? null, heading: p.heading ?? null, simulated: p.simulated }));
    } catch { /* the next fix retries */ }
  }

  /** Share for `minutes` (0 = ghost mode: stop now and hide your last position). */
  async share(minutes: number) {
    await this.run(async () => {
      this.view.set(await firstValueFrom(this.api.shareLocation(minutes)));
      if (minutes > 0) {
        this.lastSent = null;
        const p = await this.location.locate();
        if (p) await this.send(p);
        this.native.success();
      } else {
        this.native.thud();
      }
    });
  }

  async add(code: string): Promise<boolean> {
    return this.run(async () => {
      this.view.set(await firstValueFrom(this.api.addFriend(code.trim().toUpperCase())));
      this.toast.success('Request sent', 'You will see them here once they accept.');
    });
  }

  accept(id: string) { return this.run(async () => { this.view.set(await firstValueFrom(this.api.acceptFriend(id))); this.native.success(); }); }
  dismiss(id: string) { return this.run(async () => this.view.set(await firstValueFrom(this.api.dismissFriend(id)))); }
  remove(f: SquadFriend) { return this.run(async () => this.view.set(await firstValueFrom(this.api.removeFriend(f.userId)))); }

  async meetHere(label: string, at: { lat: number; lng: number }, meetAt: string | null) {
    return this.run(async () => {
      this.view.set(await firstValueFrom(this.api.createMeetup({ label, lat: at.lat, lng: at.lng, meetAt })));
      this.toast.success('Meeting point shared', 'Your friends see it on their map.');
    });
  }

  deleteMeetup(id: string) { return this.run(async () => this.view.set(await firstValueFrom(this.api.deleteMeetup(id)))); }

  private async run(fn: () => Promise<unknown>): Promise<boolean> {
    this.busy.set(true);
    try {
      await fn();
      return true;
    } catch (e) {
      this.toast.error('Something went wrong', errorMessage(e, 'Check your connection and try again.'));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
