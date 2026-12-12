import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService, BrandComponent, ClockService, IconComponent } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

interface NavItem { path: string; label: string; icon: string; badge?: () => number; managerOnly?: boolean; }

@Component({
  selector: 'sw-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, BrandComponent, IconComponent],
  template: `
    <div class="shell" [class.collapsed]="collapsed()">
      <aside class="side">
        <div class="brand"><sw-brand [size]="26" sub="Control" /></div>
        <nav aria-label="Main">
          @for (n of nav; track n.path) {
            @if (!n.managerOnly || isManager()) {
              <a [routerLink]="n.path" routerLinkActive="on" [title]="n.label">
                <sw-icon [name]="n.icon" [size]="18" /><span>{{ n.label }}</span>
                @if (n.badge && n.badge() > 0) { <b class="badge">{{ n.badge() }}</b> }
              </a>
            }
          }
        </nav>
        <div class="side-foot">
          <div class="ai" [class.on]="store.aiStatus()?.claudeConfigured">
            <sw-icon name="brain" [size]="15" />
            <div><b>{{ store.aiStatus()?.claudeConfigured ? 'Claude AI' : 'Rule-based AI' }}</b>
              <small>{{ store.aiStatus()?.claudeConfigured ? 'Suggestions only · human decides' : 'Offline mode · human decides' }}</small></div>
          </div>
          <div class="me">
            <span class="av">{{ initials() }}</span>
            <div class="who"><b>{{ auth.user()?.displayName }}</b><small>{{ roleLabel() }}</small></div>
            <button class="btn ghost sm" (click)="logout()" aria-label="Sign out" title="Sign out"><sw-icon name="log-out" [size]="16" /></button>
          </div>
        </div>
      </aside>

      <div class="main">
        <header class="top">
          <button class="btn ghost sm collapse" (click)="collapsed.set(!collapsed())" aria-label="Toggle sidebar"><sw-icon name="layout-dashboard" [size]="16" /></button>
          <div class="fest">
            <b>{{ store.festival()?.name ?? 'Loading…' }}</b>
            <span class="faint">{{ store.festival()?.locationName }}</span>
          </div>
          <div class="grow"></div>
          <span class="conn" [class.online]="store.connection() === 'online'" [attr.aria-label]="'Realtime ' + store.connection()">
            <span class="dot" [class.pulse]="store.connection() === 'online'"></span>{{ store.connection() === 'online' ? 'Live' : store.connection() === 'connecting' ? 'Connecting…' : 'Offline' }}
          </span>
          <span class="time mono">{{ time() }}</span>
          <a class="btn sm" routerLink="/simulation" title="Simulation controls"><sw-icon name="radio" [size]="15" /> Simulation</a>
        </header>
        @if (store.error() && !store.bundle()) {
          <div class="page"><div class="panel empty"><sw-icon name="circle-alert" [size]="28" /><p class="title">{{ store.error() }}</p><button class="btn" (click)="store.ensureLoaded(true)">Retry</button></div></div>
        } @else {
          <router-outlet />
        }
      </div>
    </div>
  `,
  styles: [`
    .shell { display: grid; grid-template-columns: 248px 1fr; min-height: 100vh; transition: grid-template-columns .25s var(--sw-ease); }
    .shell.collapsed { grid-template-columns: 72px 1fr; }
    .side { position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; border-right: 1px solid var(--sw-line); background: rgba(8, 13, 24, 0.7); backdrop-filter: blur(12px); padding: 18px 12px; overflow: hidden; }
    .brand { padding: 2px 8px 20px; }
    nav { display: flex; flex-direction: column; gap: 2px; flex: 1; overflow-y: auto; }
    nav a { display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 12px; border-radius: 10px; color: var(--sw-text-2); font-weight: 520; font-size: 14px; white-space: nowrap; position: relative; }
    nav a:hover { background: rgba(255,255,255,.04); color: var(--sw-text); }
    nav a.on { background: rgba(46, 230, 255, 0.08); color: var(--sw-text); box-shadow: inset 2px 0 0 var(--sw-cyan); }
    nav a.on sw-icon { color: var(--sw-cyan); }
    .badge { margin-left: auto; min-width: 22px; height: 20px; padding: 0 6px; border-radius: 10px; background: var(--sw-red); color: #1a0007; font: 700 11.5px/20px var(--sw-font-mono); text-align: center; }
    .collapsed nav a span, .collapsed .who, .collapsed .ai div, .collapsed .brand ::ng-deep .label { display: none; }
    .collapsed .badge { position: absolute; top: 2px; right: 2px; min-width: 16px; height: 16px; font-size: 10px; line-height: 16px; padding: 0 4px; }
    .side-foot { display: flex; flex-direction: column; gap: 10px; padding-top: 12px; border-top: 1px solid var(--sw-line); }
    .ai { display: flex; gap: 10px; align-items: center; padding: 10px; border-radius: 12px; background: rgba(167,139,250,.07); border: 1px solid rgba(167,139,250,.2); color: #cdbdff; }
    .ai div { display: flex; flex-direction: column; } .ai b { font-size: 12.5px; } .ai small { font-size: 11px; color: var(--sw-text-3); }
    .me { display: flex; align-items: center; gap: 10px; padding: 4px; }
    .av { width: 34px; height: 34px; border-radius: 10px; flex: none; display: grid; place-items: center; background: linear-gradient(140deg, #2ee6ff, #3d7bff); color: #00141a; font: 750 13px var(--sw-font-display); }
    .who { display: flex; flex-direction: column; min-width: 0; flex: 1; } .who b { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .who small { font-size: 11.5px; color: var(--sw-text-3); }
    .main { min-width: 0; }
    .top { position: sticky; top: 0; z-index: 20; height: 60px; display: flex; align-items: center; gap: 14px; padding: 0 22px; border-bottom: 1px solid var(--sw-line); background: rgba(5, 8, 15, 0.75); backdrop-filter: blur(14px); }
    .fest { display: flex; align-items: baseline; gap: 10px; min-width: 0; } .fest b { font-size: 15px; white-space: nowrap; } .fest span { font-size: 13px; white-space: nowrap; }
    .grow { flex: 1; }
    .conn { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--sw-text-3); } .conn .dot { color: var(--sw-text-3); }
    .conn.online { color: #7ff0c2; } .conn.online .dot { color: var(--sw-green); }
    .time { font-size: 13px; color: var(--sw-text-2); }
    @media (max-width: 900px) { .shell, .shell.collapsed { grid-template-columns: 72px 1fr; } nav a span, .who, .ai div { display: none; } .fest span, .time { display: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly store = inject(OpsStore);
  private readonly router = inject(Router);
  private readonly clock = inject(ClockService);
  readonly collapsed = signal(false);
  readonly isManager = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));
  readonly time = computed(() => new Date(this.clock.now()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
  readonly roleLabel = computed(() => ({ STAFF: 'Staff', MANAGER: 'Operations manager', ADMIN: 'Administrator', PARTICIPANT: 'Participant' })[this.auth.user()?.role ?? 'STAFF']);

  readonly nav: NavItem[] = [
    { path: '/overview', label: 'Overview', icon: 'layout-dashboard' },
    { path: '/incidents', label: 'Incidents', icon: 'triangle-alert', badge: () => this.store.overview()?.kpis.openReports ?? 0 },
    { path: '/help', label: 'Help requests', icon: 'hand-heart', badge: () => this.store.overview()?.kpis.openHelp ?? 0 },
    { path: '/alerts', label: 'Alerts', icon: 'megaphone' },
    { path: '/team', label: 'Team', icon: 'users' },
    { path: '/analytics', label: 'Analytics', icon: 'bar-chart3' },
    { path: '/lost-found', label: 'Lost & found', icon: 'package-search' },
    { path: '/assistant', label: 'AI assistant', icon: 'sparkles' },
  ];

  ngOnInit() { this.store.ensureLoaded(); }

  initials() {
    return (this.auth.user()?.displayName ?? '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  }

  async logout() {
    await this.auth.logout();
    this.store.reset();
    this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
