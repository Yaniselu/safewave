import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, BadgeEarned, RewardsState, ToastService } from '@sw/shared';

/** Frame id → CSS ring for the profile photo. */
export const FRAMES: Record<string, string> = {
  FRAME_NEON: 'conic-gradient(from 0deg, #d6f33c, #9dff6a, #d6f33c, #f4ff9a, #d6f33c)',
  FRAME_WAVE: 'conic-gradient(from 90deg, #3aa0ff, #4fd8ff, #2fe09b, #3aa0ff)',
  FRAME_SUNSET: 'conic-gradient(from 200deg, #ff4fd8, #ff7a59, #ffc93d, #ff4fd8)',
  FRAME_GOLD: 'conic-gradient(from 30deg, #ffe7a3, #d4a72c, #fff3c4, #b8860b, #ffe7a3)',
};

/**
 * Rewards state for the signed-in user, shared by Home, Profile and the Rewards screen. The
 * server owns every rule (streaks, odds, the wallet limit); this only caches what it returns.
 */
@Injectable({ providedIn: 'root' })
export class RewardsStore {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly state = signal<RewardsState | null>(null);
  private loading: Promise<void> | null = null;
  private reported = new Set<string>();

  readonly spinsLeft = computed(() => { const s = this.state(); return s ? (s.freeSpinAvailable ? 1 : 0) + s.bonusSpins : 0; });
  /** Something to do today: check in or spin. Drives the dot on Home. */
  readonly pending = computed(() => { const s = this.state(); return !!s && (!s.checkedInToday || this.spinsLeft() > 0); });
  readonly frame = computed(() => { const f = this.state()?.equippedFrame; return f ? FRAMES[f] ?? null : null; });
  readonly earnedBadges = computed(() => this.state()?.badges.filter((b) => b.earnedAt).length ?? 0);

  load(force = false): Promise<void> {
    if (this.loading && !force) return this.loading;
    this.loading = firstValueFrom(this.api.rewards()).then((s) => this.state.set(s)).catch(() => { this.loading = null; });
    return this.loading;
  }

  set(s: RewardsState) { this.state.set(s); }

  /** Map and route missions: reported once per day per app session, silently. */
  report(mission: 'VIEW_MAP' | 'PLAN_ROUTE') {
    const key = mission + new Date().toDateString();
    const st = this.state();
    if (this.reported.has(key) || st?.missions.find((m) => m.id === mission)?.done) return;
    this.reported.add(key);
    firstValueFrom(this.api.rewardActivity(mission))
      .then((s) => {
        const pts = s.missions.find((m) => m.id === mission)?.points ?? 0;
        this.state.set(s);
        if (pts) this.toast.success(`+${pts} points`, s.missions.find((m) => m.id === mission)?.title);
      })
      .catch(() => this.reported.delete(key));
  }

  announce(badges: BadgeEarned[]) {
    for (const b of badges) this.toast.success(`New badge: ${b.title}`, '+25 points');
  }

  reset() { this.state.set(null); this.loading = null; this.reported.clear(); }
}
