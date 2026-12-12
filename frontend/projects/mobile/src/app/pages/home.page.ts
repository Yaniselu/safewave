import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import {
  ApiService, AuthService, CrowdLegendComponent, IconComponent, LEVEL_LABEL, MyHelpRequest, MyReport,
  NumberTickerComponent, STATUS_LABEL, HELP_STATUS_LABEL, TimeAgoPipe, compact, densityColor,
} from '@sw/shared';
import { FestivalMapComponent } from '@sw/shared/map';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-home',
  imports: [FestivalMapComponent, IonContent, IonRefresher, IonRefresherContent, RouterLink, IconComponent, NumberTickerComponent, CrowdLegendComponent, TimeAgoPipe],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage implements OnInit {
  readonly store = inject(FestivalStore);
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  readonly reports = signal<MyReport[]>([]);
  readonly help = signal<MyHelpRequest[]>([]);
  readonly statusLabel = STATUS_LABEL;
  readonly helpLabel = HELP_STATUS_LABEL;
  readonly levelLabel = LEVEL_LABEL;
  readonly color = densityColor;
  readonly compact = compact;

  readonly firstName = computed(() => (this.auth.user()?.displayName ?? '').split(' ')[0]);
  readonly busiest = computed(() => this.store.ranked().filter((x) => x.zone.kind !== 'SERVICE').slice(0, 3));
  readonly quietest = computed(() => [...this.store.ranked()].reverse().filter((x) => x.zone.kind !== 'SERVICE' && x.zone.kind !== 'CAMPING').slice(0, 3));
  readonly attendance = computed(() => this.store.crowd().reduce((s, c) => s + c.peopleEstimate, 0));
  readonly activeItems = computed(() => [
    ...this.help().filter((h) => h.status !== 'RESOLVED').map((h) => ({ kind: 'help' as const, id: h.id, title: h.kindLabel, status: this.helpLabel[h.status], s: h.status, at: h.updatedAt, zone: h.zoneName })),
    ...this.reports().filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS').map((r) => ({ kind: 'report' as const, id: r.id, title: r.categoryLabel, status: this.statusLabel[r.status], s: r.status, at: r.updatedAt, zone: r.zoneName })),
  ].slice(0, 4));

  ngOnInit() {
    this.loadMine();
    this.store.ensureLoaded();
  }

  async loadMine() {
    try {
      const [r, h] = await Promise.all([firstValueFrom(this.api.myReports()), firstValueFrom(this.api.myHelp())]);
      this.reports.set(r);
      this.help.set(h);
    } catch { /* non-blocking */ }
  }

  async refresh(ev: CustomEvent) {
    await Promise.all([this.store.ensureLoaded(true), this.loadMine()]);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  greeting(): string {
    const h = new Date().getHours();
    return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }
}
