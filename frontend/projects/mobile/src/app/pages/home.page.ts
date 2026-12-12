import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import {
  ApiService, AuthService, IconComponent, LEVEL_LABEL, MyHelpRequest, MyReport,
  NumberTickerComponent, STATUS_LABEL, HELP_STATUS_LABEL, TimeAgoPipe, compact, densityColor , SecureSrcDirective } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';
import { LineupStore, clock } from '../core/lineup.store';
import { SquadStore, friendColor } from '../core/squad.store';
import { RewardsStore } from '../rewards/rewards.store';

@Component({
  selector: 'sw-home',
  imports: [IonContent, IonRefresher, IonRefresherContent, RouterLink, IconComponent, SecureSrcDirective, NumberTickerComponent, TimeAgoPipe],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage implements OnInit {
  readonly store = inject(FestivalStore);
  readonly auth = inject(AuthService);
  readonly rewards = inject(RewardsStore);
  readonly checkInPts = computed(() => this.rewards.state()?.missions.find((m) => m.id === 'CHECK_IN')?.points ?? 10);
  private readonly api = inject(ApiService);
  readonly lineup = inject(LineupStore);
  readonly squad = inject(SquadStore);
  readonly friendColor = friendColor;
  readonly clock = clock;
  /** The next favourite set, for the line-up card. */
  readonly nextFav = computed(() => this.lineup.favorites().find((p) => Date.parse(p.startsAt) > this.lineup.now()) ?? null);
  readonly squadFaces = computed(() => this.squad.friends().slice(0, 4));
  readonly squadOnMap = computed(() => this.squad.friends().filter((f) => f.position).length);
  readonly reports = signal<MyReport[]>([]);
  readonly help = signal<MyHelpRequest[]>([]);
  readonly statusLabel = STATUS_LABEL;
  readonly helpLabel = HELP_STATUS_LABEL;
  readonly levelLabel = LEVEL_LABEL;
  readonly color = densityColor;
  readonly compact = compact;

  readonly firstName = computed(() => (this.auth.user()?.displayName ?? '').split(' ')[0]);
  readonly busiest = computed(() => this.store.ranked().filter((x) => x.zone.kind !== 'SERVICE').slice(0, 4));
  readonly quietest = computed(() => [...this.store.ranked()].reverse().filter((x) => x.zone.kind !== 'SERVICE' && x.zone.kind !== 'CAMPING' && x.zone.kind !== 'ENTRANCE').slice(0, 4));
  readonly zoneTab = signal<'busy' | 'space'>('busy');
  readonly zoneList = computed(() => (this.zoneTab() === 'busy' ? this.busiest() : this.quietest()));
  readonly initials = computed(() => (this.auth.user()?.displayName ?? '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase());
  readonly attendance = computed(() => this.store.crowd().reduce((s, c) => s + c.peopleEstimate, 0));
  readonly activeItems = computed(() => [
    ...this.help().filter((h) => h.status !== 'RESOLVED').map((h) => ({ kind: 'help' as const, id: h.id, title: h.kindLabel, status: this.helpLabel[h.status], s: h.status, at: h.updatedAt, zone: h.zoneName })),
    ...this.reports().filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS').map((r) => ({ kind: 'report' as const, id: r.id, title: r.categoryLabel, status: this.statusLabel[r.status], s: r.status, at: r.updatedAt, zone: r.zoneName })),
  ].slice(0, 4));

  readonly staff = computed(() => this.auth.hasRole('STAFF', 'MANAGER', 'ADMIN'));
  /** One tap: route to the nearest one (by walking time, around crowds). */
  readonly goTo = [
    { key: 'FOOD', label: 'Food', icon: 'utensils' }, { key: 'TOILET', label: 'Toilets', icon: 'toilet' },
    { key: 'WATER', label: 'Water', icon: 'droplets' }, { key: 'MEDICAL', label: 'Medical', icon: 'heart-pulse' },
  ];
  /** Suggested questions for Velo AI, picked from what is happening right now. */
  readonly asks = computed(() => {
    const p = this.packed();
    return [
      p ? `${p.zone.name} looks packed. Where else can I go?` : 'Where is it less crowded right now?',
      'Take me to the Food Corner',
      'Unde e cea mai apropiată toaletă?',
    ];
  });
  private readonly entrances = computed(() => this.store.ranked().filter((x) => x.zone.kind === 'ENTRANCE'));
  readonly bestEntrance = computed(() => this.entrances().at(-1) ?? null);
  readonly worstEntrance = computed(() => (this.entrances().length > 1 ? this.entrances()[0] : null));
  readonly packed = computed(() => this.busiest().find((x) => x.crowd!.densityPct >= 80 && x.zone.kind !== 'ENTRANCE') ?? null);
  readonly dayLabel = computed(() => {
    const f = this.store.festival();
    if (!f) return '';
    const start = new Date(f.startsAt), end = new Date(f.endsAt), now = new Date();
    const day = 86_400_000;
    const total = Math.max(1, Math.round((end.getTime() - start.getTime()) / day));
    if (now < start) { const d = Math.ceil((start.getTime() - now.getTime()) / day); return d <= 1 ? 'Starts tomorrow' : `Starts in ${d} days`; }
    if (now > end) return 'Festival ended';
    return `Day ${Math.min(total, Math.floor((now.getTime() - start.getTime()) / day) + 1)} of ${total}`;
  });
  readonly hydration = computed(() => {
    const h = new Date().getHours();
    if (h >= 11 && h < 18) return { title: 'Hot hours: drink water every 30 min', text: 'Free refill points are on the map. Shade near the beach and chill zones.' };
    if (h >= 18 || h < 2) return { title: 'Evening: keep your group together', text: 'Agree on a meeting point, e.g. the info tent, in case phones die.' };
    return { title: 'Late night: plan your way home', text: 'Check the exit and transport info before the last set ends.' };
  });

  ngOnInit() {
    this.loadMine();
    this.store.ensureLoaded();
    this.lineup.ensureLoaded();
    this.squad.ensureLoaded();
    this.rewards.load(true);
  }

  async loadMine() {
    try {
      const [r, h] = await Promise.all([firstValueFrom(this.api.myReports()), firstValueFrom(this.api.myHelp())]);
      this.reports.set(r);
      this.help.set(h);
    } catch { /* non-blocking */ }
  }

  async refresh(ev: CustomEvent) {
    await Promise.all([this.store.ensureLoaded(true), this.loadMine(), this.lineup.ensureLoaded(true), this.squad.ensureLoaded(true), this.rewards.load(true)]);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  initialsOf(name: string) { return name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }
  minsTo(iso: string) {
    const m = Math.round((Date.parse(iso) - this.lineup.now()) / 60_000);
    return m <= 0 ? 'now' : m < 60 ? `in ${m} min` : `at ${clock(iso)}`;
  }

  greeting(): string {
    const h = new Date().getHours();
    return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }
}
