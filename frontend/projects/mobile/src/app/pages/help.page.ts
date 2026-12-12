import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, HelpKind, IconComponent, MyHelpRequest, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';

const KINDS: { key: HelpKind; label: string; icon: string }[] = [
  { key: 'UNWELL', label: 'Feeling unwell', icon: 'heart-pulse' },
  { key: 'INJURY', label: 'Injury', icon: 'ambulance' },
  { key: 'LOST_PERSON', label: 'Lost friend or child', icon: 'users' },
  { key: 'UNSAFE', label: 'I feel unsafe', icon: 'shield-alert' },
  { key: 'ACCESSIBILITY', label: 'Accessibility support', icon: 'accessibility' },
  { key: 'OTHER', label: 'Something else', icon: 'circle-help' },
];

@Component({
  selector: 'sw-help',
  imports: [IonContent, FormsModule, RouterLink, IconComponent],
  templateUrl: './help.page.html',
  styleUrl: './help.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelpPage implements OnInit {
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly location = inject(LocationService);
  readonly kinds = KINDS;
  readonly kind = signal<HelpKind | null>(null);
  readonly description = signal('');
  readonly zoneId = signal<string | null>(null);
  readonly share = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly sent = signal<MyHelpRequest | null>(null);
  readonly simulated = signal(false);
  readonly canSend = computed(() => !!this.kind() && (this.kind() !== 'OTHER' || this.description().trim().length > 0));

  ngOnInit() { this.store.ensureLoaded(); }

  async send() {
    const fid = this.store.festivalId();
    if (!fid || !this.canSend()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      let lat: number | null = null, lng: number | null = null;
      if (this.share()) {
        const p = await this.location.locate();
        if (p) { lat = p.lat; lng = p.lng; this.simulated.set(p.simulated); }
      }
      const res = await firstValueFrom(this.api.createHelp(fid, {
        kind: this.kind()!, description: this.description().trim() || undefined, zoneId: this.zoneId(),
        shareLocation: this.share() && lat !== null, lat, lng,
      }));
      this.sent.set(res);
      navigator.vibrate?.([40, 30, 40]);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
