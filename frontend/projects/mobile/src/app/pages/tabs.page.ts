import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonRouterOutlet } from '@ionic/angular';
import { IconComponent } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-tabs',
  imports: [IonRouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  template: `
    <ion-router-outlet />
    <nav class="tabbar glass" aria-label="Main">
      <a routerLink="/home" routerLinkActive="on"><sw-icon name="home" /><span>Home</span></a>
      <a routerLink="/map" routerLinkActive="on"><sw-icon name="map" /><span>Map</span></a>
      <a routerLink="/report" class="fab" aria-label="Report an issue"><sw-icon name="plus" [size]="26" [stroke]="2.4" /></a>
      <a routerLink="/inbox" routerLinkActive="on" class="rel"><sw-icon name="bell" /><span>Inbox</span>
        @if (store.unread() > 0) { <b class="badge">{{ store.unread() > 9 ? '9+' : store.unread() }}</b> }</a>
      <a routerLink="/profile" routerLinkActive="on"><sw-icon name="user" /><span>Me</span></a>
    </nav>
  `,
  styles: [`
    :host { display: block; height: 100%; }
    .tabbar { position: absolute; z-index: 20; left: 12px; right: 12px; bottom: calc(env(safe-area-inset-bottom, 0px) + 12px);
      height: 66px; border-radius: 22px; display: grid; grid-template-columns: repeat(5, 1fr); align-items: center; padding: 0 6px; }
    a { display: flex; flex-direction: column; align-items: center; gap: 3px; color: var(--sw-text-3); font-size: 10.5px; font-weight: 600; letter-spacing: .02em; transition: color .2s; }
    a.on { color: var(--sw-text); } a.on sw-icon { color: var(--sw-cyan); }
    .fab { justify-self: center; width: 54px; height: 54px; border-radius: 18px; display: grid; place-items: center; color: var(--sw-accent-ink);
      background: linear-gradient(140deg, #2ee6ff, #3d7bff); box-shadow: 0 10px 30px -8px rgba(46,230,255,.7); transform: translateY(-14px); }
    .rel { position: relative; }
    .badge { position: absolute; top: -4px; left: 50%; margin-left: 5px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 99px;
      background: var(--sw-red); color: #fff; font-size: 10.5px; display: grid; place-items: center; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabsPage implements OnInit {
  readonly store = inject(FestivalStore);
  ngOnInit() { this.store.ensureLoaded(); }
}
