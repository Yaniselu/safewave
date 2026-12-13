import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, BrandComponent, OpsScope, ClockService, IconComponent, SecureSrcDirective, TimeAgoPipe, ToastService, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

interface NavItem { path: string; label: string; icon: string; badge?: () => number; managerOnly?: boolean; adminOnly?: boolean; need?: (s: OpsScope) => boolean; }
interface NavGroup { title: string | null; items: NavItem[]; adminOnly?: boolean; }

@Component({
  selector: 'sw-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, BrandComponent, IconComponent, SecureSrcDirective, TimeAgoPipe],
  host: { '(document:keydown)': 'onKey($event)', '(document:click)': 'onDocClick($event)' },
  template: `
    <div class="shell" [class.collapsed]="collapsed()">
      <aside class="side panel">
        <div class="brand"><sw-brand [size]="34" sub="Control" /></div>
        <nav aria-label="Main" class="scroll-thin">
          @for (g of groups; track $index) {
            @if (g.title && (!g.adminOnly || isAdmin()) && groupVisible(g)) { <p class="grp label">{{ g.title }}</p> }
            @for (n of g.items; track n.path) {
              @if (visible(n)) {
                <a [routerLink]="n.path" routerLinkActive="on" [title]="n.label">
                  <span class="ico"><sw-icon [name]="n.icon" [size]="16" /></span><span class="label">{{ n.label }}</span>
                  @if (n.badge && n.badge() > 0) { <b class="badge">{{ n.badge() }}</b> }
                </a>
              }
            }
          }
        </nav>
        <div class="side-foot">
          <div class="ai" [class.on]="store.aiStatus()?.claudeConfigured" [title]="store.aiStatus()?.claudeConfigured ? 'Claude AI' : 'Rule-based AI'">
            <span class="ico"><sw-icon name="brain" [size]="15" /></span>
            <div class="label"><b>{{ store.aiStatus()?.claudeConfigured ? 'Claude AI' : 'Rule-based AI' }}</b>
              <small>{{ store.aiStatus()?.claudeConfigured ? 'Suggestions only · human decides' : 'Offline mode · human decides' }}</small></div>
          </div>
          <button class="logout" (click)="logout()" title="Sign out">
            <span class="ico"><sw-icon name="log-out" [size]="16" /></span><span class="label">Log out</span>
          </button>
        </div>
      </aside>

      <div class="main">
        <header class="top">
          <button class="btn round glass-btn" (click)="collapsed.set(!collapsed())" aria-label="Toggle sidebar" title="Toggle sidebar"><sw-icon name="panel-left" [size]="17" /></button>
          <form class="search" role="search" (submit)="search($event)">
            <sw-icon name="search" [size]="16" />
            <input #searchBox type="search" name="q" placeholder="Search incidents, zones, reporters…" maxlength="80" aria-label="Search incidents" />
            <kbd>⌘K</kbd>
          </form>
          <div class="fest">
            <span class="dot" [class.pulse]="store.connection() === 'online'" [class.on]="store.connection() === 'online'"></span>
            <b>{{ store.festival()?.name ?? 'Loading…' }}</b>
            <span class="faint">{{ store.connection() === 'online' ? 'Live' : store.connection() === 'connecting' ? 'Connecting…' : 'Offline' }} · {{ time() }}</span>
          </div>
          <div class="grow"></div>
          <div class="bell-wrap">
            <button class="btn round glass-btn bell" (click)="toggleBell()" [attr.aria-expanded]="bellOpen()" aria-haspopup="dialog"
                    [attr.aria-label]="store.unread() ? store.unread() + ' new notifications' : 'Notifications'" title="Notifications">
              <sw-icon name="bell" [size]="17" />
              @if (store.unread() > 0) { <b class="bdg">{{ store.unread() > 99 ? '99+' : store.unread() }}</b> }
            </button>
            @if (bellOpen()) {
              <div class="bell-pop panel" role="dialog" aria-label="Notifications">
                <div class="bh"><b>Notifications</b><span class="faint">{{ store.connection() === 'online' ? 'Live' : 'Reconnecting…' }}</span>
                  <button class="btn ghost sm" (click)="store.markAllSeen()">Mark all read</button></div>
                <div class="btog">
                  <label><input type="checkbox" [checked]="store.desktop()" (change)="store.setDesktop($any($event.target).checked)" /> Desktop notifications</label>
                  <label><input type="checkbox" [checked]="store.sound()" (change)="store.setSound($any($event.target).checked)" /> Sound for urgent</label>
                </div>
                <div class="blist scroll-thin">
                  @for (f of store.feed(); track f.id) {
                    <button class="bi" [class.new]="isNew(f.at)" (click)="openFeed(f.link)">
                      <span class="bico" [attr.data-k]="f.kind" [class.crit]="f.severity === 'CRITICAL' || f.severity === 'HIGH'"><sw-icon [name]="feedIcon(f.kind)" [size]="14" /></span>
                      <span class="bt"><b>{{ f.title }}</b>@if (f.detail) { <small>{{ f.detail }}</small> }<small class="faint">{{ f.at | ago }}</small></span>
                    </button>
                  } @empty { <p class="faint bempty">Nothing yet. New reports, help requests, alerts and lost items appear here live.</p> }
                </div>
              </div>
            }
          </div>
          <a class="btn round glass-btn" routerLink="/alerts" title="Alerts" aria-label="Alerts"><sw-icon name="megaphone" [size]="17" /></a>
          <a class="btn round glass-btn" routerLink="/simulation" title="Simulation controls" aria-label="Simulation controls"><sw-icon name="radio" [size]="17" /></a>
          <div class="me-wrap">
            <button class="me" (click)="menuOpen.set(!menuOpen())" [attr.aria-expanded]="menuOpen()" aria-haspopup="menu">
              @if (auth.user()?.avatarUrl; as url) { <img class="av" [swSecureSrc]="url" alt="" /> } @else { <span class="av">{{ initials() }}</span> }
              <span class="who"><b>{{ auth.user()?.displayName }}</b><small>{{ auth.user()?.email }}</small></span>
              <sw-icon name="chevron-down" [size]="16" />
            </button>
            @if (menuOpen()) {
              <div class="menu" role="menu">
                <div class="mrole"><small class="faint">Signed in as</small><b>{{ roleLabel() }}</b>
                  @if (store.scopeLabel()) { <small class="scope" [class.full]="store.full()"><sw-icon [name]="store.full() ? 'eye' : 'shield'" [size]="12" /> {{ store.scopeLabel() }}</small> }</div>
                <button role="menuitem" (click)="openPassword()"><sw-icon name="key-round" [size]="15" /> Change password</button>
                <button role="menuitem" (click)="logout()"><sw-icon name="log-out" [size]="15" /> Sign out</button>
              </div>
            }
          </div>
        </header>
        @if (store.error() && !store.bundle()) {
          <div class="page"><div class="panel empty"><sw-icon name="circle-alert" [size]="28" /><p class="title">{{ store.error() }}</p><button class="btn" (click)="store.ensureLoaded(true)">Retry</button></div></div>
        } @else {
          <router-outlet />
        }
      </div>
    </div>

    @if (pwOpen()) {
      <div class="modal-back" (click)="pwOpen.set(false)">
        <form class="modal" (click)="$event.stopPropagation()" (submit)="changePassword($event)">
          <h2><sw-icon name="key-round" [size]="18" /> Change password</h2>
          <label class="field"><span>Current password</span><input name="cur" type="password" autocomplete="current-password" required /></label>
          <label class="field"><span>New password</span><input name="next" type="password" autocomplete="new-password" minlength="10" maxlength="128" required />
            <span class="hint">At least 10 characters. Other devices are signed out.</span></label>
          <label class="field"><span>Repeat new password</span><input name="again" type="password" autocomplete="new-password" required /></label>
          @if (pwError()) { <p class="pwerr" role="alert">{{ pwError() }}</p> }
          <div class="acts"><button type="button" class="btn" (click)="pwOpen.set(false)">Cancel</button>
            <button class="btn primary" type="submit" [disabled]="pwBusy()">{{ pwBusy() ? 'Saving…' : 'Change password' }}</button></div>
        </form>
      </div>
    }
  `,
  styles: [`
    .shell { display: grid; grid-template-columns: 264px minmax(0, 1fr); gap: 20px; min-height: 100vh; padding: 20px; transition: grid-template-columns .25s var(--sw-ease); }
    .shell.collapsed { grid-template-columns: 84px minmax(0, 1fr); }

    /* Sidebar: a floating glass card */
    .side { position: sticky; top: 20px; height: calc(100vh - 40px); display: flex; flex-direction: column; padding: 22px 14px 14px; border-radius: var(--sw-radius-l); overflow: hidden; }
    .brand { padding: 0 8px 22px; }
    nav { display: flex; flex-direction: column; gap: 8px; flex: 1; overflow-y: auto; margin: 0 -4px; padding: 0 4px; }
    .grp { font-size: 12.5px; color: var(--sw-text-2); margin: 12px 10px 2px; white-space: nowrap; }
    nav a, .logout {
      display: flex; align-items: center; gap: 12px; height: 48px; padding: 0 7px; border-radius: var(--sw-radius-pill); flex: none;
      background: var(--sw-surface); border: 1px solid var(--sw-line); color: var(--sw-text); font-weight: 500; font-size: 14px; white-space: nowrap; position: relative;
      transition: background .2s, border-color .2s;
    }
    nav a:hover, .logout:hover { background: var(--sw-surface-2); border-color: var(--sw-line-strong); }
    nav a.on { background: var(--sw-surface-2); border-color: var(--sw-line-strong); }
    nav a.on .ico { background: var(--sw-lime); color: var(--sw-accent-ink); }
    .ico { width: 34px; height: 34px; border-radius: 50%; flex: none; display: grid; place-items: center; background: var(--sw-surface-3); color: var(--sw-text); transition: background .2s, color .2s; }
    .badge { margin-left: auto; margin-right: 6px; min-width: 24px; height: 22px; padding: 0 7px; border-radius: 11px; background: var(--sw-red); color: #fff; font: 650 11.5px/22px var(--sw-font); text-align: center; }
    .side-foot { display: flex; flex-direction: column; gap: 10px; padding-top: 14px; }
    .ai { display: flex; gap: 10px; align-items: center; padding: 8px 12px 8px 7px; border-radius: 22px; background: rgba(167,139,250,.1); border: 1px solid rgba(167,139,250,.24); color: #d6c9ff; }
    .ai .ico { background: rgba(167,139,250,.2); color: #e4dbff; }
    .ai div { display: flex; flex-direction: column; min-width: 0; } .ai b { font-size: 12.5px; } .ai small { font-size: 11px; color: var(--sw-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .logout { cursor: pointer; font: inherit; font-size: 14px; font-weight: 500; text-align: left; }

    .collapsed .label, .collapsed .brand ::ng-deep .label { display: none !important; }
    .collapsed .brand { padding-left: 11px; }
    .collapsed nav a, .collapsed .logout { justify-content: center; padding: 0; width: 48px; align-self: center; }
    .collapsed .ai { justify-content: center; padding: 7px; width: 48px; align-self: center; }
    .collapsed .badge { position: absolute; top: -2px; right: -4px; margin: 0; min-width: 18px; height: 18px; font-size: 10px; line-height: 18px; padding: 0 5px; }

    /* Top bar: floating glass controls, no bar background */
    .main { min-width: 0; }
    .top { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; min-height: 52px; }
    .glass-btn { width: 48px; height: 48px; background: var(--sw-surface); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border-color: var(--sw-line-strong); color: var(--sw-text); flex: none; }
    .search { display: flex; align-items: center; gap: 10px; height: 48px; width: min(360px, 32vw); padding: 0 8px 0 16px; border-radius: 16px;
      background: var(--sw-surface); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); color: var(--sw-text-2); }
    .search:focus-within { border-color: rgba(var(--sw-lime-rgb), .55); }
    .search input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--sw-text); font: inherit; font-size: 14px; }
    .search input::placeholder { color: var(--sw-text-2); }
    .search input::-webkit-search-cancel-button { filter: invert(1); opacity: .5; }
    kbd { height: 32px; min-width: 40px; padding: 0 8px; border-radius: 10px; display: grid; place-items: center; background: var(--sw-surface-3); color: var(--sw-text); font: 560 12px var(--sw-font); }
    .fest { display: flex; align-items: center; gap: 9px; height: 48px; padding: 0 16px; border-radius: var(--sw-radius-pill); min-width: 0;
      background: var(--sw-surface); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line); }
    .fest b { font-size: 14px; font-weight: 560; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .fest span.faint { font-size: 13px; white-space: nowrap; }
    .fest .dot { color: var(--sw-text-3); } .fest .dot.on { color: var(--sw-lime); }
    .grow { flex: 1; }
    .me-wrap { position: relative; }
    .bell-wrap { position: relative; }
    .bell { position: relative; }
    .bdg { position: absolute; top: -4px; right: -4px; min-width: 19px; height: 19px; padding: 0 5px; border-radius: 10px; background: var(--sw-red); color: #fff; font: 700 10.5px/19px var(--sw-font); text-align: center; border: 2px solid #121315; }
    .bell-pop { position: absolute; right: 0; top: calc(100% + 8px); z-index: 45; width: 380px; max-width: calc(100vw - 32px); padding: 12px; border-radius: 22px; display: flex; flex-direction: column; gap: 8px;
      background: rgba(22, 23, 26, .97); border: 1px solid var(--sw-line-strong); box-shadow: 0 24px 60px rgba(0,0,0,.5); animation: sw-rise .18s var(--sw-ease); }
    .bh { display: flex; align-items: center; gap: 8px; padding: 0 4px; } .bh b { font-size: 14.5px; } .bh .faint { font-size: 12px; flex: 1; }
    .btog { display: flex; gap: 14px; flex-wrap: wrap; padding: 6px 4px 8px; border-bottom: 1px solid var(--sw-line); font-size: 12.5px; color: var(--sw-text-2); }
    .btog label { display: flex; gap: 6px; align-items: center; cursor: pointer; } .btog input { accent-color: var(--sw-lime); }
    .blist { max-height: min(60vh, 460px); overflow-y: auto; display: flex; flex-direction: column; gap: 4px; margin: 0 -4px; padding: 0 4px; }
    .bi { display: flex; gap: 10px; align-items: flex-start; text-align: left; padding: 9px 8px; border-radius: 14px; border: 0; background: transparent; cursor: pointer; color: inherit; font: inherit; width: 100%; }
    .bi:hover { background: var(--sw-surface-2); } .bi.new { background: rgba(214, 243, 60, .06); }
    .bi.new .bt b::after { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--sw-lime); margin-left: 6px; vertical-align: middle; }
    .bico { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--sw-surface-3); color: var(--sw-text-2); }
    .bico[data-k="help"], .bico.crit { background: rgba(255,77,109,.16); color: #ff8ca1; }
    .bico[data-k="insight"] { background: rgba(167,139,250,.16); color: #cdbdff; }
    .bico[data-k="alert"] { background: rgba(214,243,60,.12); color: var(--sw-lime); }
    .bico[data-k="safety"] { background: rgba(255,201,61,.14); color: var(--sw-yellow); }
    .bt { display: flex; flex-direction: column; gap: 2px; min-width: 0; } .bt b { font-size: 13px; font-weight: 600; }
    .bt small { font-size: 12px; color: var(--sw-text-2); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .bt small.faint { color: var(--sw-text-3); }
    .bempty { padding: 18px 8px; font-size: 13px; text-align: center; }
    .me { display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 14px 0 6px; border-radius: var(--sw-radius-pill); cursor: pointer; color: var(--sw-text);
      background: var(--sw-surface); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); }
    .me:hover { background: var(--sw-surface-2); }
    .av { width: 40px; height: 40px; border-radius: 50%; flex: none; display: grid; place-items: center; object-fit: cover; background: var(--sw-pill); color: var(--sw-pill-ink); font: 650 14px var(--sw-font-display); }
    .who { display: flex; flex-direction: column; min-width: 0; text-align: left; line-height: 1.25; }
    .who b { font-size: 14px; font-weight: 560; white-space: nowrap; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
    .who small { font-size: 12px; color: var(--sw-text-3); white-space: nowrap; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
    .menu { position: absolute; right: 0; top: calc(100% + 8px); z-index: 40; min-width: 220px; padding: 8px; border-radius: 20px; display: flex; flex-direction: column; gap: 4px;
      background: rgba(26, 27, 29, .9); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); box-shadow: 0 24px 50px -20px #000; }
    .mrole { display: flex; flex-direction: column; padding: 8px 10px; } .mrole b { font-size: 13.5px; font-weight: 560; }
    .mrole .scope { display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; padding: 3px 9px; border-radius: 999px; width: fit-content; background: var(--sw-surface-3); color: var(--sw-text-2); font-size: 11.5px; }
    .mrole .scope.full { background: rgba(214, 255, 79, .14); color: var(--sw-lime); }
    .menu button { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 14px; border: 0; background: var(--sw-surface); cursor: pointer; font-size: 13.5px; }
    .menu button:hover { background: var(--sw-surface-3); }
    .pwerr { color: #ff98aa; font-size: 13px; }

    @media (max-width: 1280px) { .fest span.faint { display: none; } }
    @media (max-width: 1100px) { .fest { display: none; } .who { display: none; } .me { padding-right: 10px; } }
    @media (max-width: 900px) {
      .shell, .shell.collapsed { grid-template-columns: 84px minmax(0, 1fr); gap: 12px; padding: 12px; }
      .side { top: 12px; height: calc(100vh - 24px); }
      .label, .brand ::ng-deep .label { display: none !important; }
      .brand { padding-left: 11px; }
      nav a, .logout { justify-content: center; padding: 0; width: 48px; align-self: center; }
      .ai { justify-content: center; padding: 7px; width: 48px; align-self: center; }
      .badge { position: absolute; top: -2px; right: -4px; margin: 0; min-width: 18px; height: 18px; font-size: 10px; line-height: 18px; padding: 0 5px; }
      .search { flex: 1; width: auto; } kbd { display: none; }
    }
    /* Phones: the sidebar becomes a floating bottom bar, the top bar keeps only search + account. */
    @media (max-width: 640px) {
      .shell, .shell.collapsed { grid-template-columns: minmax(0, 1fr); gap: 0; padding: 10px 10px calc(env(safe-area-inset-bottom, 0px) + 90px); }
      .side { position: fixed; z-index: 50; top: auto; left: 10px; right: 10px; bottom: calc(env(safe-area-inset-bottom, 0px) + 10px); height: 66px;
        flex-direction: row; align-items: center; padding: 0 8px; border-radius: 999px; background: rgba(22, 23, 25, .72); }
      .brand, .side-foot, .grp { display: none; }
      nav { flex-direction: row; align-items: center; gap: 4px; overflow-x: auto; overflow-y: hidden; margin: 0; padding: 0; scrollbar-width: none; }
      nav::-webkit-scrollbar { display: none; }
      nav a { width: 50px; height: 50px; justify-content: center; padding: 0; border-color: transparent; background: transparent; }
      nav a.on { background: transparent; border-color: transparent; }
      .ico { width: 40px; height: 40px; }
      .badge { top: 0; right: 0; }
      .top { gap: 8px; margin-bottom: 12px; }
      .top > .glass-btn:first-child, .top > a.glass-btn[routerLink="/simulation"] { display: none; }
      .glass-btn { width: 44px; height: 44px; }
      .search { height: 44px; min-width: 0; padding-left: 12px; }
      .me { height: 46px; padding: 0 8px 0 4px; } .av { width: 36px; height: 36px; }
      .grow { display: none; }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly store = inject(OpsStore);
  private readonly router = inject(Router);
  private readonly clock = inject(ClockService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  readonly collapsed = signal(false);
  readonly menuOpen = signal(false);
  readonly bellOpen = signal(false);
  /** Unread marker frozen when the panel opens, so items stay highlighted while you read them. */
  private openedSeen = 0;
  readonly isManager = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));
  readonly isAdmin = computed(() => this.auth.hasRole('ADMIN'));
  readonly time = computed(() => new Date(this.clock.now()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
  readonly roleLabel = computed(() => ({ STAFF: 'Staff', MANAGER: 'Operations manager', ADMIN: 'Administrator', PARTICIPANT: 'Participant' })[this.auth.user()?.role ?? 'STAFF']);

  readonly groups: NavGroup[] = [
    { title: null, items: [
      { path: '/overview', label: 'Dashboard', icon: 'layout-dashboard' },
      { path: '/incidents', label: 'Incidents', icon: 'triangle-alert', badge: () => this.store.overview()?.kpis.openReports ?? 0 },
      { path: '/help', label: 'Help requests', icon: 'hand-heart', badge: () => this.store.overview()?.kpis.openHelp ?? 0 },
      { path: '/alerts', label: 'Alerts', icon: 'megaphone' },
    ] },
    { title: 'Response', items: [
      { path: '/team', label: 'Team', icon: 'users' },
      { path: '/safety', label: 'Safety', icon: 'shield-alert', badge: () => this.store.closures().length + (this.store.evacuation().active ? 1 : 0) },
      { path: '/lost-found', label: 'Lost & found', icon: 'package-search', need: (s) => s.lostFound },
      { path: '/vouchers', label: 'Vouchers', icon: 'ticket' },
    ] },
    { title: 'Festival', items: [
      { path: '/lineup', label: 'Line-up', icon: 'list-music' },
    ] },
    { title: 'Intelligence', items: [
      { path: '/analytics', label: 'Analytics', icon: 'bar-chart3', need: (s) => s.full },
      { path: '/assistant', label: 'AI assistant', icon: 'sparkles', need: (s) => s.full },
      { path: '/review', label: 'Festival review', icon: 'clipboard-list', need: (s) => s.full },
    ] },
    { title: 'Learn', items: [
      { path: '/tutorial', label: 'Tutorial', icon: 'graduation-cap' },
    ] },
    { title: 'Admin', adminOnly: true, items: [
      { path: '/accounts', label: 'Accounts', icon: 'user-cog', adminOnly: true },
      { path: '/audit', label: 'Audit log', icon: 'scroll-text', adminOnly: true },
    ] },
  ];

  ngOnInit() { this.store.ensureLoaded(); }

  visible(n: NavItem) {
    if (n.managerOnly && !this.isManager()) return false;
    if (n.adminOnly && !this.isAdmin()) return false;
    if (n.need) { const s = this.store.scope(); return !!s && n.need(s); }
    return true;
  }
  groupVisible(g: NavGroup) { return g.items.some((n) => this.visible(n)); }

  initials() {
    return (this.auth.user()?.displayName ?? '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  }

  /** ⌘K / Ctrl+K focuses the search box; Escape closes the account menu. */
  onKey(ev: KeyboardEvent) {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      this.searchBox()?.nativeElement.focus();
      this.searchBox()?.nativeElement.select();
    } else if (ev.key === 'Escape') {
      this.menuOpen.set(false);
      if (this.bellOpen()) this.closeBell();
    }
  }

  onDocClick(ev: MouseEvent) {
    const t = ev.target as Node;
    if (this.menuOpen() && !this.host.nativeElement.querySelector('.me-wrap')?.contains(t)) this.menuOpen.set(false);
    if (this.bellOpen() && !this.host.nativeElement.querySelector('.bell-wrap')?.contains(t)) this.closeBell();
  }

  toggleBell() {
    if (this.bellOpen()) { this.closeBell(); return; }
    this.openedSeen = this.store.seenAt();
    this.bellOpen.set(true);
    this.menuOpen.set(false);
  }

  private closeBell() {
    this.bellOpen.set(false);
    this.store.markAllSeen();
  }

  isNew(at: string) { return Date.parse(at) > this.openedSeen; }

  openFeed(link: string | null) {
    this.closeBell();
    if (link) this.router.navigateByUrl(link);
  }

  feedIcon(kind: string): string {
    return ({ report: 'triangle-alert', help: 'hand-heart', insight: 'sparkles', alert: 'megaphone', lostfound: 'package', safety: 'construction', notification: 'bell' } as Record<string, string>)[kind] ?? 'radio';
  }

  search(ev: Event) {
    ev.preventDefault();
    const input = this.searchBox()?.nativeElement;
    const q = input?.value.trim() ?? '';
    this.router.navigate(['/incidents'], { queryParams: q ? { search: q } : {} });
    input?.blur();
  }

  readonly pwOpen = signal(false);
  readonly pwBusy = signal(false);
  readonly pwError = signal<string | null>(null);

  openPassword() {
    this.menuOpen.set(false);
    this.pwError.set(null);
    this.pwOpen.set(true);
  }

  async changePassword(ev: Event) {
    ev.preventDefault();
    const f = new FormData(ev.target as HTMLFormElement);
    const cur = String(f.get('cur') ?? ''), next = String(f.get('next') ?? ''), again = String(f.get('again') ?? '');
    if (next.length < 10) { this.pwError.set('The new password needs at least 10 characters.'); return; }
    if (next !== again) { this.pwError.set('The two new passwords do not match.'); return; }
    this.pwBusy.set(true);
    this.pwError.set(null);
    try {
      await firstValueFrom(this.api.changePassword(cur, next));
      this.pwOpen.set(false);
      this.toast.success('Password changed', 'Other devices were signed out.');
    } catch (e) {
      this.pwError.set(errorMessage(e));
    } finally {
      this.pwBusy.set(false);
    }
  }

  async logout() {
    this.menuOpen.set(false);
    await this.auth.logout();
    this.store.reset();
    this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
