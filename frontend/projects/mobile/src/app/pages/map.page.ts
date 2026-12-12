import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import {
  CrowdLegendComponent, IconComponent, LEVEL_LABEL, NumberTickerComponent, VENUE_META, VenueView, ZoneView,
  compact, densityColor,
} from '@sw/shared';
import { FestivalMapComponent } from '@sw/shared/map';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';

@Component({
  selector: 'sw-map',
  imports: [FestivalMapComponent, IconComponent, CrowdLegendComponent, NumberTickerComponent],
  templateUrl: './map.page.html',
  styleUrl: './map.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapPage {
  readonly store = inject(FestivalStore);
  readonly location = inject(LocationService);
  private readonly router = inject(Router);
  private readonly map = viewChild(FestivalMapComponent);

  readonly selectedZone = signal<ZoneView | null>(null);
  readonly selectedVenue = signal<VenueView | null>(null);
  readonly expanded = signal(false);
  readonly showHeat = signal(true);
  readonly showVenues = signal(true);
  readonly locating = signal(false);
  readonly meta = VENUE_META;
  readonly levelLabel = LEVEL_LABEL;
  readonly color = densityColor;
  readonly compact = compact;

  readonly zoneCrowd = computed(() => {
    const z = this.selectedZone();
    return z ? this.store.crowdByZone().get(z.id) ?? null : null;
  });
  readonly zoneVenues = computed(() => {
    const z = this.selectedZone();
    return z ? (this.store.bundle()?.venues ?? []).filter((v) => v.zoneId === z.id) : [];
  });
  readonly alternatives = computed(() => {
    const z = this.selectedZone();
    const c = this.zoneCrowd();
    if (!z || !c || c.densityPct < 70) return [];
    return this.store.ranked().filter((x) => x.zone.id !== z.id && x.zone.kind === z.kind || (z.kind === 'STAGE' && ['CHILL', 'BEACH', 'FOOD'].includes(x.zone.kind)))
      .filter((x) => x.crowd!.densityPct < 60).slice(-2).reverse();
  });
  readonly ringDash = computed(() => {
    const pct = this.zoneCrowd()?.densityPct ?? 0;
    const c = 2 * Math.PI * 34;
    return `${(pct / 100) * c} ${c}`;
  });

  selectZone(z: ZoneView) {
    this.selectedVenue.set(null);
    this.selectedZone.set(z);
    this.expanded.set(false);
    this.map()?.flyToZone(z.id);
    navigator.vibrate?.(10);
  }

  selectVenue(id: string) {
    const v = this.store.bundle()?.venues.find((x) => x.id === id) ?? null;
    this.selectedZone.set(null);
    this.selectedVenue.set(v);
    if (v) this.map()?.flyTo(v.lat, v.lng, 18);
  }

  close() {
    this.selectedZone.set(null);
    this.selectedVenue.set(null);
  }

  async locate() {
    this.locating.set(true);
    const p = await this.location.locate();
    this.locating.set(false);
    if (p) this.map()?.flyTo(p.lat, p.lng, 17.6);
  }

  reportHere() {
    const z = this.selectedZone();
    this.router.navigate(['/report'], { queryParams: z ? { zone: z.id } : {} });
  }

  findNearest(kind: 'MEDICAL' | 'WATER' | 'TOILET' | 'INFO') {
    const venues = (this.store.bundle()?.venues ?? []).filter((v) => v.kind === kind);
    if (!venues.length) return;
    const from = this.location.position() ?? { lat: this.store.festival()!.centerLat, lng: this.store.festival()!.centerLng };
    const best = venues.reduce((a, b) => (dist(from, a) < dist(from, b) ? a : b));
    this.selectVenue(best.id);
  }
}

function dist(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  return (a.lat - b.lat) ** 2 + (a.lng - b.lng) ** 2;
}
