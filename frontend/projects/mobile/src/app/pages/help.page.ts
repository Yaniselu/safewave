import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, HelpKind, IconComponent, MyHelpRequest, REQUESTED_TEAM_LABEL, RequestedTeam, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';

interface TeamOption { key: RequestedTeam; label: string; hint: string; icon: string; tone: string; kinds: HelpKind[]; quick: string[] }

/** Step 1: who should come. Each team lists the situations it handles and one-tap phrases. */
const TEAMS: TeamOption[] = [
  { key: 'MEDICAL', label: 'Medics', hint: 'Feeling unwell, injury, someone fainted', icon: 'stethoscope', tone: 'red',
    kinds: ['UNWELL', 'INJURY', 'OTHER'], quick: ['Someone fainted', 'Bleeding', 'Too hot, dizzy', 'Allergic reaction', 'Hurt my ankle'] },
  { key: 'SECURITY', label: 'Security', hint: 'Fight, harassment, I feel unsafe, lost child', icon: 'shield-check', tone: 'blue',
    kinds: ['UNSAFE', 'LOST_PERSON', 'OTHER'], quick: ['Someone is following me', 'Fight nearby', 'Lost my child', 'Crowd pushing'] },
  { key: 'OPERATIONS', label: 'Festival staff', hint: 'Accessibility, broken facility, blocked path', icon: 'hard-hat', tone: 'amber',
    kinds: ['ACCESSIBILITY', 'OTHER'], quick: ['I need wheelchair access', 'Need a quiet place', 'Path is blocked', 'No water at refill point'] },
  { key: 'INFO', label: 'Info team', hint: 'Lost friend, directions, questions', icon: 'info', tone: 'lime',
    kinds: ['LOST_PERSON', 'OTHER'], quick: ['Can’t find my friends', 'Phone battery died', 'Where is the exit?'] },
];

const KIND_META: Record<HelpKind, { label: string; icon: string }> = {
  UNWELL: { label: 'Feeling unwell', icon: 'heart-pulse' },
  INJURY: { label: 'Injury', icon: 'ambulance' },
  LOST_PERSON: { label: 'Lost friend or child', icon: 'users' },
  UNSAFE: { label: 'I feel unsafe', icon: 'shield-alert' },
  ACCESSIBILITY: { label: 'Accessibility', icon: 'accessibility' },
  OTHER: { label: 'Something else', icon: 'circle-help' },
};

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
  readonly teams = TEAMS;
  readonly kindMeta = KIND_META;
  readonly teamLabel = REQUESTED_TEAM_LABEL;
  readonly team = signal<TeamOption | null>(null);
  readonly kind = signal<HelpKind | null>(null);
  readonly description = signal('');
  readonly zoneId = signal<string | null>(null);
  readonly share = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly sent = signal<MyHelpRequest | null>(null);
  readonly simulated = signal(false);
  private readonly content = viewChild(IonContent);
  readonly step = computed(() => (this.sent() ? 3 : this.team() ? 2 : 1));
  readonly needsText = computed(() => this.kind() === 'OTHER');
  readonly canSend = computed(() => !!this.team() && !!this.kind() && (!this.needsText() || this.description().trim().length > 2));

  ngOnInit() { this.store.ensureLoaded(); }

  pickTeam(t: TeamOption) {
    this.team.set(t);
    this.content()?.scrollToTop(0);
    this.kind.set(t.kinds[0]);
    this.error.set(null);
    navigator.vibrate?.(12);
  }

  back() {
    this.team.set(null);
    this.kind.set(null);
  }

  addPhrase(p: string) {
    const cur = this.description().trim();
    if (cur.includes(p)) return;
    this.description.set(cur ? `${cur}. ${p}` : p);
  }

  async send() {
    const fid = this.store.festivalId();
    const t = this.team();
    if (!fid || !t || !this.canSend()) return;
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
        shareLocation: this.share() && lat !== null, lat, lng, requestedTeam: t.key,
      }));
      this.sent.set(res);
      this.content()?.scrollToTop(250);
      navigator.vibrate?.([40, 30, 40]);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
