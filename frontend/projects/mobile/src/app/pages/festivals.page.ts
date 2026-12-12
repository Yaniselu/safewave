import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, FestivalSummary, IconComponent, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-festivals',
  imports: [IonContent, IconComponent],
  template: `
    <ion-content>
      <div class="page-pad">
        <p class="eyebrow">Step 1 of 1</p>
        <h1 class="title">Choose your festival</h1>
        @if (loading()) {
          <div class="skeleton" style="height:120px;margin-top:20px"></div>
        } @else if (error()) {
          <div class="empty"><sw-icon name="circle-alert" [size]="28" /><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
        } @else {
          @for (f of festivals(); track f.id) {
            <button class="fest panel" (click)="choose(f)" [disabled]="busy()">
              <div class="top"><span class="chip" [class.green]="f.status === 'LIVE'">@if (f.status === 'LIVE') {<span class="dot pulse"></span>} {{ f.status }}</span></div>
              <h2>{{ f.name }}</h2>
              <p class="muted"><sw-icon name="map-pin" [size]="14" /> {{ f.locationName }}</p>
              <p class="faint small">{{ f.tagline }}</p>
              <span class="go"><sw-icon name="arrow-right" /></span>
            </button>
          } @empty {
            <div class="empty"><p class="title">No festivals available yet</p></div>
          }
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .title { font-size: 28px; margin: 6px 0 18px; }
    .fest { width: 100%; text-align: left; padding: 18px; display: flex; flex-direction: column; gap: 6px; position: relative; cursor: pointer; margin-bottom: 12px; }
    .fest h2 { font-size: 21px; } .fest p { display: flex; gap: 6px; align-items: center; } .small { font-size: 12.5px; }
    .go { position: absolute; right: 16px; bottom: 16px; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-accent); color: var(--sw-accent-ink); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FestivalsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly store = inject(FestivalStore);
  private readonly router = inject(Router);
  readonly festivals = signal<FestivalSummary[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit() { this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set(null);
    try { this.festivals.set(await firstValueFrom(this.api.festivals())); }
    catch (e) { this.error.set(errorMessage(e)); }
    finally { this.loading.set(false); }
  }

  async choose(f: FestivalSummary) {
    this.busy.set(true);
    try {
      this.auth.setUser(await firstValueFrom(this.api.selectFestival(f.id)));
      this.store.reset();
      // First time at this festival: offer to verify the ticket (skippable).
      const verified = await firstValueFrom(this.api.myTickets()).then((t) => t.some((x) => x.festivalId === f.id)).catch(() => true);
      await this.router.navigateByUrl(verified || f.status === 'ENDED' ? '/home' : '/ticket?first=1', { replaceUrl: true });
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
