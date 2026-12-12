import { Injectable, inject, signal } from '@angular/core';
import { currentPosition } from '@sw/shared';
import { FestivalStore, metres } from './festival.store';

export interface Located { lat: number; lng: number; simulated: boolean; }

/**
 * Device location for the map and reports. When the device is not at the festival (e.g. during
 * a remote demo) it falls back to a clearly labelled simulated position at the main entrance.
 */
@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly store = inject(FestivalStore);
  readonly position = signal<Located | null>(null);

  async locate(): Promise<Located | null> {
    const f = this.store.festival();
    if (!f) return null;
    const real = await currentPosition();
    let pos: Located;
    if (real && metres(real, { lat: f.centerLat, lng: f.centerLng }) < 1500) {
      pos = { lat: real.lat, lng: real.lng, simulated: false };
    } else {
      const gate = this.store.zones().find((z) => z.code === 'MAIN_STAGE') ?? this.store.zones()[0];
      pos = { lat: (gate?.centerLat ?? f.centerLat) - 0.00042, lng: (gate?.centerLng ?? f.centerLng) + 0.00055, simulated: true };
    }
    this.position.set(pos);
    return pos;
  }
}
