import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, PerformanceView, RealtimeService, StageView, ToastService } from '@sw/shared';
import { NativeService } from './native.service';

/** Minutes before a favourite set starts that the reminder fires. */
export const REMIND_BEFORE_MIN = 15;

export interface StageNow { stage: StageView; now: PerformanceView | null; next: PerformanceView | null; progress: number; }

/**
 * The festival line-up, kept live over WebSocket. Delays and cancellations announced by the organisers
 * show up instantly; favourite sets get a local reminder 15 minutes before they start, which is moved
 * when a set is delayed and removed when it is cancelled.
 */
@Injectable({ providedIn: 'root' })
export class LineupStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly native = inject(NativeService);
  private readonly toast = inject(ToastService);

  readonly stages = signal<StageView[]>([]);
  readonly sets = signal<PerformanceView[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Ticks every 20 s so "now playing" and countdowns stay current. */
  readonly now = signal(Date.now());
  /** Server clock minus device clock, so a wrong phone clock does not break "now playing". */
  private skew = 0;
  private loadedFor: string | null = null;
  private wired = false;

  constructor() {
    const t = setInterval(() => this.now.set(Date.now() + this.skew), 20_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  readonly byStage = computed(() => {
    const m = new Map<string, PerformanceView[]>();
    for (const p of this.sets()) (m.get(p.stageId) ?? m.set(p.stageId, []).get(p.stageId)!).push(p);
    m.forEach((l) => l.sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
    return m;
  });

  /** For each stage: who is on now, who is next, and how far into the current set we are. */
  readonly live = computed<StageNow[]>(() => {
    const t = this.now();
    return this.stages().map((stage) => {
      const list = (this.byStage().get(stage.id) ?? []).filter((p) => p.status !== 'CANCELLED');
      const now = list.find((p) => Date.parse(p.startsAt) <= t && Date.parse(p.endsAt) > t) ?? null;
      const next = list.find((p) => Date.parse(p.startsAt) > t) ?? null;
      const progress = now ? (t - Date.parse(now.startsAt)) / (Date.parse(now.endsAt) - Date.parse(now.startsAt)) : 0;
      return { stage, now, next, progress: Math.min(1, Math.max(0, progress)) };
    });
  });

  readonly nowPlaying = computed(() => this.live().filter((s) => s.now));
  readonly favorites = computed(() => this.sets().filter((p) => p.favorite && p.status !== 'CANCELLED' && Date.parse(p.endsAt) > this.now())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
  /** Sets running late or called off that have not finished yet. */
  readonly changes = computed(() => this.sets().filter((p) => (p.status === 'DELAYED' || p.status === 'CANCELLED') && Date.parse(p.endsAt) > this.now()));

  async ensureLoaded(force = false) {
    const fid = this.auth.user()?.selectedFestivalId;
    if (!fid || (!force && this.loadedFor === fid && this.sets().length)) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const l = await firstValueFrom(this.api.lineup(fid));
      this.skew = Date.parse(l.serverTime) - Date.now();
      this.now.set(Date.now() + this.skew);
      this.stages.set(l.stages);
      this.sets.set(l.performances);
      this.loadedFor = fid;
      this.wire();
      this.syncReminders();
    } catch {
      this.error.set('Could not load the line-up. Pull to retry.');
    } finally {
      this.loading.set(false);
    }
  }

  private wire() {
    if (this.wired) return;
    this.wired = true;
    this.realtime.on<PerformanceView[]>('lineup.updated').subscribe((e) => {
      const changed = new Map(e.data.map((p) => [p.id, p]));
      // Favourites are per user: the broadcast does not know ours, so keep the local flag.
      this.sets.update((l) => {
        const out = l.map((p) => (changed.has(p.id) ? { ...changed.get(p.id)!, favorite: p.favorite } : p));
        for (const p of e.data) if (!l.some((x) => x.id === p.id)) out.push({ ...p, favorite: false });
        return out;
      });
      this.syncReminders();
    });
    this.realtime.on<{ id: string }>('lineup.removed').subscribe((e) => {
      this.sets.update((l) => l.filter((p) => p.id !== e.data.id));
      this.syncReminders();
    });
    this.realtime.on('demo.reset').subscribe(() => this.ensureLoaded(true));
    this.realtime.reconnected.subscribe(() => this.ensureLoaded(true));
  }

  async toggleFavorite(p: PerformanceView) {
    const on = !p.favorite;
    this.patch(p.id, { favorite: on });
    this.native.tap();
    try {
      await firstValueFrom(this.api.star(p.id, on));
      if (on) {
        const allowed = await this.native.allowNotifications();
        this.toast.show('success', `${p.artist} saved`, allowed
          ? `We'll remind you ${REMIND_BEFORE_MIN} min before and tell you about any delay.`
          : 'Turn on notifications to get a reminder before the set.', 4500);
      }
      this.syncReminders();
    } catch {
      this.patch(p.id, { favorite: !on });
      this.toast.error('Could not save', 'Check your connection and try again.');
    }
  }

  /** One local reminder per upcoming favourite, re-planned after every change (only what changed). */
  private syncReminders() {
    const t = Date.now() + this.skew;
    const want = new Map<string, { title: string; body: string; at: number }>();
    for (const p of this.sets()) {
      const at = Date.parse(p.startsAt) - REMIND_BEFORE_MIN * 60_000 - this.skew;
      if (!p.favorite || p.status === 'CANCELLED' || at <= t) continue;
      const late = p.delayMinutes > 0 ? ` (running ${p.delayMinutes} min late)` : '';
      want.set(`set:${p.id}`, { title: `${p.artist} in ${REMIND_BEFORE_MIN} min`, body: `${p.stage} · starts ${clock(p.startsAt)}${late}`, at });
    }
    for (const key of this.scheduled.keys()) if (!want.has(key)) { this.native.cancel(key); this.scheduled.delete(key); }
    for (const [key, r] of want) {
      const sig = `${r.at}|${r.body}`;
      if (this.scheduled.get(key) === sig) continue;
      this.scheduled.set(key, sig);
      this.native.schedule(key, r.title, r.body, new Date(r.at));
    }
  }
  private readonly scheduled = new Map<string, string>();

  private patch(id: string, change: Partial<PerformanceView>) {
    this.sets.update((l) => l.map((p) => (p.id === id ? { ...p, ...change } : p)));
  }
}

/** 21:30 in the festival's time zone (Bucharest), whatever the phone's zone. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
}
