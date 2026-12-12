import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { IconComponent, VENUE_META } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-emergency',
  imports: [IonContent, RouterLink, IconComponent],
  template: `
    <ion-content>
      <div class="page-head">
        <a class="back" routerLink="/home" aria-label="Back"><sw-icon name="arrow-left" /></a>
        <div><p class="eyebrow">Official instructions</p><h1>Emergency</h1></div>
      </div>
      <div class="body">
        <a class="call" href="tel:112"><sw-icon name="phone" [size]="28" /><div><b>Call 112</b><span>Free · works without credit · EU emergency number</span></div></a>
        <div class="panel info">
          <h2>From the organizers</h2>
          <p>{{ store.festival()?.emergencyInfo }}</p>
        </div>
        <h2 class="h">Nearest help points</h2>
        @for (v of points(); track v.id) {
          <div class="pt panel">
            <span class="ic" [style.color]="meta[v.kind].color"><sw-icon [name]="meta[v.kind].icon" /></span>
            <div><b>{{ v.name }}</b><small class="faint">{{ v.description ?? meta[v.kind].label }}@if (v.openHours) { · {{ v.openHours }} }</small></div>
          </div>
        }
        <h2 class="h">If there is a crowd emergency</h2>
        <ol class="tips">
          <li>Stay calm and keep your arms up in front of your chest to protect your breathing space.</li>
          <li>Move diagonally, away from the pressure, towards the nearest open space or emergency exit.</li>
          <li>If someone falls, shout and help them up. Alert staff in hi-vis vests.</li>
          <li>Follow announcements from the stage screens and the SAFEWAVE alerts.</li>
        </ol>
        <a class="btn block lg" routerLink="/help"><sw-icon name="hand-heart" /> Request help from staff</a>
      </div>
    </ion-content>
  `,
  styles: [`
    .body { padding: 4px 18px 40px; display: flex; flex-direction: column; gap: 12px; }
    .call { display: flex; gap: 14px; align-items: center; padding: 18px; border-radius: 20px; color: #fff; background: linear-gradient(120deg, #c81e43, #ff4d6d); box-shadow: 0 20px 50px -20px rgba(255,77,109,.9); }
    .call b { font: 750 24px/1 var(--sw-font-display); display: block; } .call span { font-size: 12.5px; opacity: .9; }
    .info { padding: 16px; } .info h2 { font-size: 15px; margin-bottom: 6px; } .info p { color: var(--sw-text-2); font-size: 14px; }
    .h { font-size: 16px; margin-top: 10px; }
    .pt { display: flex; gap: 12px; align-items: center; padding: 12px; } .pt div { display: flex; flex-direction: column; } .pt small { font-size: 12.5px; }
    .ic { width: 38px; height: 38px; border-radius: 12px; background: var(--sw-surface-2); display: grid; place-items: center; flex: none; }
    .tips { margin: 0; padding-left: 20px; color: var(--sw-text-2); font-size: 14px; display: flex; flex-direction: column; gap: 8px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmergencyPage implements OnInit {
  readonly store = inject(FestivalStore);
  readonly meta = VENUE_META;
  readonly points = computed(() => (this.store.bundle()?.venues ?? []).filter((v) => v.kind === 'MEDICAL' || v.kind === 'SECURITY' || v.kind === 'EXIT' || v.kind === 'INFO'));
  ngOnInit() { this.store.ensureLoaded(); }
}
