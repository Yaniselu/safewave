import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, inject, input, viewChild } from '@angular/core';
import type { MapBundle } from '../api/models';
import { loadSite } from './festival-map.component';
import { FestivalScene } from './real-map-scene';

/**
 * A non-interactive, slowly orbiting 3D view of the real festival town, for backgrounds such as
 * the sign-in screen. Uses only the bundled basemap (no API call, so it works before sign-in).
 */
@Component({
  selector: 'sw-map-backdrop',
  template: `<div #host class="host"></div>`,
  styles: [`:host { display: block; position: absolute; inset: 0; background: #16181d; } .host { position: absolute; inset: 0; }`],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapBackdropComponent implements AfterViewInit, OnDestroy {
  /** Centre of the view; defaults to the Costinești festival site. */
  readonly lat = input(43.9625);
  readonly lng = input(28.6435);
  readonly name = input('Costinești');

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly zone = inject(NgZone);
  private scene: FestivalScene | null = null;

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => {
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const bundle = {
        festival: { name: this.name(), centerLat: this.lat(), centerLng: this.lng() },
        zones: [], venues: [], crowd: [], attention: [],
      } as unknown as MapBundle;
      try {
        this.scene = new FestivalScene(this.host().nativeElement, bundle, { interactive: false, compact: false, pitch: 58, reducedMotion }, {
          click: () => undefined, viewChanged: () => undefined,
        });
        this.scene.orbit();
        fetch(new URL('assets/maps/costinesti-basemap.geojson', document.baseURI)).then((r) => r.json()).then((b) => this.scene?.setBasemap(b)).catch(() => undefined);
        loadSite().then((x) => this.scene?.setSite(x));
      } catch {
        // No WebGL: the plain background colour stays.
      }
    });
  }

  ngOnDestroy() { this.scene?.dispose(); this.scene = null; }
}
