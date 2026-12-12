import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, MyReport, ReportCategory, densityColor, errorMessage, preparePhoto } from '@sw/shared';
import { FestivalMapComponent } from '@sw/shared/map';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';

interface CategoryOption { key: ReportCategory; label: string; hint: string; icon: string; tone: string; }

const CATEGORIES: CategoryOption[] = [
  { key: 'CROWDED_AREA', label: 'Crowded area', hint: 'Too packed, pushing', icon: 'users', tone: 'red' },
  { key: 'LONG_QUEUE', label: 'Long queue', hint: 'Gates, bars, toilets', icon: 'timer', tone: 'yellow' },
  { key: 'INFRASTRUCTURE', label: 'Something broken', hint: 'Toilets, lights, fences', icon: 'zap', tone: 'cyan' },
  { key: 'LOST_ITEM', label: 'Lost item', hint: 'Phone, wallet, keys', icon: 'package-search', tone: 'violet' },
  { key: 'MEDICAL', label: 'Medical assistance', hint: 'Someone needs care', icon: 'heart-pulse', tone: 'red' },
  { key: 'OTHER', label: 'Other', hint: 'Anything else', icon: 'message-square', tone: 'cyan' },
];

@Component({
  selector: 'sw-report',
  imports: [FestivalMapComponent, IonContent, FormsModule, RouterLink, IconComponent],
  templateUrl: './report.page.html',
  styleUrl: './report.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportPage implements OnInit, OnDestroy {
  readonly zone = input<string | undefined>();
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly location = inject(LocationService);
  private readonly router = inject(Router);

  readonly categories = CATEGORIES;
  readonly step = signal<1 | 2 | 3>(1);
  readonly category = signal<CategoryOption | null>(null);
  readonly zoneId = signal<string | null>(null);
  readonly picked = signal<{ lat: number; lng: number } | null>(null);
  readonly pickMode = signal(false);
  readonly description = signal('');
  readonly photo = signal<Blob | null>(null);
  readonly photoUrl = signal<string | null>(null);
  readonly busy = signal(false);
  readonly locating = signal(false);
  readonly error = signal<string | null>(null);
  readonly created = signal<MyReport | null>(null);
  readonly simulatedLocation = signal(false);
  readonly color = densityColor;

  readonly zones = computed(() => this.store.zones().filter((z) => z.kind !== 'SERVICE' || true));
  readonly selectedZone = computed(() => this.store.zones().find((z) => z.id === this.zoneId()) ?? null);
  readonly canSubmit = computed(() => !!this.category() && (!!this.zoneId() || !!this.picked())
    && (this.category()!.key !== 'OTHER' || this.description().trim().length > 0) && this.description().length <= 500);

  ngOnInit() {
    this.store.ensureLoaded();
    if (this.zone()) this.zoneId.set(this.zone()!);
  }

  ngOnDestroy() {
    const u = this.photoUrl();
    if (u) URL.revokeObjectURL(u);
  }

  choose(c: CategoryOption) {
    this.category.set(c);
    this.step.set(2);
  }

  pickZone(id: string) {
    this.zoneId.set(this.zoneId() === id ? null : id);
    this.picked.set(null);
    this.simulatedLocation.set(false);
  }

  async useLocation() {
    this.locating.set(true);
    const p = await this.location.locate();
    this.locating.set(false);
    if (!p) { this.error.set('Location is not available. Pick the area instead.'); return; }
    this.picked.set({ lat: p.lat, lng: p.lng });
    this.simulatedLocation.set(p.simulated);
    this.zoneId.set(null);
  }

  onMapClick(p: { lat: number; lng: number }) {
    if (!this.pickMode()) return;
    this.picked.set(p);
    this.zoneId.set(null);
    this.simulatedLocation.set(false);
  }

  async onPhoto(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const blob = await preparePhoto(file);
      const old = this.photoUrl();
      if (old) URL.revokeObjectURL(old);
      this.photo.set(blob);
      this.photoUrl.set(URL.createObjectURL(blob));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not use this photo.');
    }
  }

  removePhoto() {
    const old = this.photoUrl();
    if (old) URL.revokeObjectURL(old);
    this.photo.set(null);
    this.photoUrl.set(null);
  }

  async submit() {
    const fid = this.store.festivalId();
    if (!fid || !this.canSubmit()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(this.api.createReport(fid, {
        category: this.category()!.key,
        description: this.description().trim() || undefined,
        zoneId: this.zoneId(),
        lat: this.picked()?.lat ?? null,
        lng: this.picked()?.lng ?? null,
        photo: this.photo(),
      }));
      this.created.set(r);
      this.step.set(3);
      navigator.vibrate?.([30, 40, 30]);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  back() {
    if (this.step() === 2) this.step.set(1);
    else this.router.navigateByUrl('/home');
  }
}
