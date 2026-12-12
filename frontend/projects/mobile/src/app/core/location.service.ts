import { Injectable, inject, signal } from '@angular/core';
import { currentPosition } from '@sw/shared';
import { FestivalStore, metres } from './festival.store';
import { Fix, NativeService } from './native.service';

/** Where the user is. `simulated` positions (remote demo, demo walk) are always labelled in the UI. */
export interface Located { lat: number; lng: number; simulated: boolean; accuracy?: number | null; heading?: number | null; }

/** Further than this from the festival centre, a GPS fix is not "at the festival". */
const ON_SITE_M = 1500;

/**
 * Device location for the map, navigation, the squad and reports. Live mode streams high-accuracy
 * GPS (and the compass heading). When the device is not at the festival (e.g. during a remote demo)
 * it falls back to a clearly labelled simulated position at the main entrance.
 */
@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly store = inject(FestivalStore);
  private readonly native = inject(NativeService);
  readonly position = signal<Located | null>(null);
  /** True while GPS is streaming (navigation or location sharing). */
  readonly live = signal(false);
  readonly error = signal<string | null>(null);
  /** True while a demo walk drives the position; real fixes are ignored meanwhile. */
  readonly demoWalking = signal(false);
  private users = 0;
  private stop: (() => void) | null = null;

  async locate(): Promise<Located | null> {
    const f = this.store.festival();
    if (!f) return null;
    if (this.live() && this.position()) return this.position();
    const real = await currentPosition();
    let pos: Located;
    if (real && metres(real, { lat: f.centerLat, lng: f.centerLng }) < ON_SITE_M) {
      pos = { lat: real.lat, lng: real.lng, simulated: false, accuracy: real.accuracy, heading: null };
    } else {
      pos = this.demoStart();
    }
    if (!this.demoWalking()) this.position.set(pos);
    return this.position();
  }

  /** Start streaming GPS. Ref-counted: navigation and location sharing can both hold it. */
  startLive() {
    this.users++;
    if (this.stop) return;
    this.live.set(true);
    this.error.set(null);
    this.stop = this.native.watch((fix) => this.onFix(fix), (msg) => {
      this.error.set(msg);
      if (!this.position()) this.locate();
    });
  }

  stopLive() {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0 || !this.stop) return;
    this.stop();
    this.stop = null;
    this.live.set(false);
  }

  /** Demo walk: moves the (simulated) position. Labelled "Demo walk" wherever it shows. */
  setSimulated(p: { lat: number; lng: number; heading: number | null }) {
    this.position.set({ ...p, simulated: true, accuracy: 4 });
  }

  private onFix(fix: Fix) {
    if (this.demoWalking()) return;
    const f = this.store.festival();
    if (!f) return;
    if (metres(fix, { lat: f.centerLat, lng: f.centerLng }) < ON_SITE_M) {
      this.position.set({ lat: fix.lat, lng: fix.lng, simulated: false, accuracy: Math.round(fix.accuracy), heading: fix.heading });
    } else if (!this.position()) {
      this.position.set(this.demoStart());
    } else if (fix.heading != null && this.position()!.simulated) {
      // Away from the festival: keep the demo position but let the compass turn the arrow.
      this.position.update((p) => (p ? { ...p, heading: fix.heading } : p));
    }
  }

  /** A fixed spot just inside the main entrance, used when the device is not at the festival. */
  private demoStart(): Located {
    const f = this.store.festival()!;
    const gate = this.store.zones().find((z) => z.code === 'MAIN_STAGE') ?? this.store.zones()[0];
    return { lat: (gate?.centerLat ?? f.centerLat) - 0.00042, lng: (gate?.centerLng ?? f.centerLng) + 0.00055, simulated: true, accuracy: null, heading: null };
  }
}
