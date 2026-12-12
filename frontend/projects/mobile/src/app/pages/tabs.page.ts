import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonRouterOutlet } from '@ionic/angular';
import { AuthService, IconComponent } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-tabs',
  imports: [IonRouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  template: `
    <ion-router-outlet />
    <nav class="tabbar" [class.six]="staff()" aria-label="Main">
      <a routerLink="/home" routerLinkActive="on"><span class="ico"><sw-icon name="home" [size]="19" /></span><span class="lb">Home</span></a>
      <a routerLink="/map" routerLinkActive="on"><span class="ico"><sw-icon name="map" [size]="19" /></span><span class="lb">Map</span></a>
      <a routerLink="/report" class="fab" aria-label="Report an issue"><sw-icon name="plus" [size]="26" [stroke]="2.4" /></a>
      @if (staff()) {
        <a routerLink="/tasks" routerLinkActive="on"><span class="ico"><sw-icon name="list-todo" [size]="19" /></span><span class="lb">Tasks</span></a>
      }
      <a routerLink="/velo" routerLinkActive="on"><span class="ico"><sw-icon name="sparkles" [size]="19" /></span><span class="lb">Velo AI</span></a>
      <a routerLink="/profile" routerLinkActive="on" class="rel"><span class="ico"><sw-icon name="user" [size]="19" /></span><span class="lb">Me</span>
        @if (store.unread() > 0) { <b class="badge" aria-label="Unread messages">{{ store.unread() > 9 ? '9+' : store.unread() }}</b> }</a>
    </nav>
  `,
  styles: [`
    :host { display: block; height: 100%; }
    .tabbar { position: absolute; z-index: 20; left: 14px; right: 14px; bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
      height: 74px; border-radius: 999px; display: grid; grid-template-columns: repeat(5, 1fr); align-items: center; padding: 0 8px;
      background: rgba(22, 23, 25, .58); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur);
      border: 1px solid var(--sw-line-strong); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 20px 40px -18px rgba(0,0,0,.8); }
    .tabbar.six { grid-template-columns: repeat(6, 1fr); padding: 0 4px; }
    .tabbar.six .ico { width: 36px; } .tabbar.six a.on .ico { width: 46px; } .tabbar.six .fab { width: 52px; height: 52px; }
    a { display: flex; flex-direction: column; align-items: center; gap: 3px; color: var(--sw-text-2); font-size: 10.5px; font-weight: 560; letter-spacing: .01em; transition: color .2s; }
    .ico { width: 40px; height: 32px; border-radius: 999px; display: grid; place-items: center; transition: background .25s var(--sw-ease), color .25s, width .25s var(--sw-ease); }
    a.on { color: var(--sw-text); }
    a.on .ico { width: 52px; background: var(--sw-lime); color: var(--sw-accent-ink); }
    .fab { justify-self: center; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; color: var(--sw-accent-ink);
      background: var(--sw-lime); box-shadow: 0 0 0 6px rgba(214, 243, 60, .16), 0 10px 26px -6px rgba(214, 243, 60, .6); }
    .fab:active { transform: scale(.95); }
    .rel { position: relative; }
    .badge { position: absolute; top: -4px; left: 50%; margin-left: 6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 99px;
      background: var(--sw-red); color: #fff; font-size: 10.5px; display: grid; place-items: center; border: 2px solid #1a1b1d; box-sizing: content-box; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabsPage implements OnInit {
  readonly store = inject(FestivalStore);
  private readonly auth = inject(AuthService);
  /** Staff see a "Tasks" tab with their field assignments. */
  readonly staff = computed(() => this.auth.hasRole('STAFF', 'MANAGER', 'ADMIN'));
  ngOnInit() { this.store.ensureLoaded(); }
}
