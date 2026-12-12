import { ChangeDetectionStrategy, Component, OnInit, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, HELP_STATUS_LABEL, IconComponent, MyHelpRequest, NotificationView, TimeAgoPipe, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-inbox',
  imports: [IonContent, IonRefresher, IonRefresherContent, IconComponent, TimeAgoPipe],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="page-pad">
        <header class="hd">
          <div><p class="eyebrow">Inbox</p><h1>Updates</h1></div>
          @if (items().length) { <button class="btn sm" (click)="readAll()"><sw-icon name="check-check" [size]="15" /> Mark all read</button> }
        </header>

        @if (store.alerts().length) {
          <h2 class="h">Festival announcements</h2>
          @for (a of store.alerts(); track a.id) {
            <article class="alert" [class.warn]="a.priority === 'WARNING'" [class.crit]="a.priority === 'CRITICAL'">
              <sw-icon name="megaphone" />
              <div><b>{{ a.title }}</b><p>{{ a.message }}</p><small class="faint">{{ a.publishedAt | ago }}@if (a.zoneName) { · {{ a.zoneName }} }</small></div>
            </article>
          }
        }

        @if (help().length) {
          <h2 class="h">Help requests</h2>
          @for (h of help(); track h.id) {
            <div class="row panel">
              <span class="ic red"><sw-icon name="hand-heart" /></span>
              <div class="grow"><b>{{ h.kindLabel }}</b><small class="faint">{{ h.assignedTeam ? h.assignedTeam + ' team' : 'Waiting for staff' }} · {{ h.updatedAt | ago }}</small>
                @if (h.resolutionNote) { <small class="note">{{ h.resolutionNote }}</small> }</div>
              <span class="chip" [class.yellow]="h.status === 'RECEIVED'" [class.cyan]="h.status === 'ASSIGNED'" [class.green]="h.status === 'RESOLVED'">{{ helpLabel[h.status] }}</span>
            </div>
          }
        }

        <h2 class="h">Notifications</h2>
        @if (loading()) {
          <div class="skeleton" style="height:70px;margin-bottom:8px"></div><div class="skeleton" style="height:70px"></div>
        } @else if (error()) {
          <div class="empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
        } @else {
          @for (n of items(); track n.id) {
            <button class="row panel n" [class.unread]="!n.read" (click)="open(n)">
              <span class="ic" [class.red]="n.kind === 'HELP_UPDATE'"><sw-icon [name]="n.kind === 'HELP_UPDATE' ? 'hand-heart' : n.kind === 'REPORT_UPDATE' ? 'triangle-alert' : 'bell'" /></span>
              <div class="grow"><b>{{ n.title }}</b><small>{{ n.body }}</small><small class="faint">{{ n.createdAt | ago }}</small></div>
              @if (!n.read) { <span class="dot" style="color: var(--sw-cyan)"></span> }
            </button>
          } @empty {
            <div class="empty"><sw-icon name="bell" [size]="28" /><p class="title">No notifications yet</p><p>Updates on your reports and help requests will appear here.</p></div>
          }
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .hd { display: flex; justify-content: space-between; align-items: flex-end; } .hd h1 { font-size: 26px; margin-top: 4px; }
    .h { font-size: 15px; margin: 20px 0 10px; color: var(--sw-text-2); }
    .alert { display: flex; gap: 12px; padding: 13px; border-radius: 20px; margin-bottom: 8px; background: rgba(214, 243, 60, .07); border: 1px solid rgba(214, 243, 60, .25); }
    .alert.warn { background: rgba(255,201,61,.08); border-color: rgba(255,201,61,.3); } .alert.crit { background: rgba(255,77,109,.1); border-color: rgba(255,77,109,.4); }
    .alert p { color: var(--sw-text-2); font-size: 13.5px; margin: 2px 0; } .alert small { font-size: 12px; }
    .row { display: flex; gap: 12px; align-items: center; padding: 12px; margin-bottom: 8px; width: 100%; text-align: left; }
    .n { cursor: pointer; } .n.unread { border-color: rgba(214, 243, 60, .3); }
    .grow { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; } .grow small { font-size: 12.5px; color: var(--sw-text-2); }
    .grow small.faint { color: var(--sw-text-3); } .note { color: #7ff0c2 !important; }
    .ic { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; flex: none; background: rgba(214, 243, 60, .1); color: var(--sw-cyan); }
    .ic.red { background: rgba(255,77,109,.12); color: #ff8ca1; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InboxPage implements OnInit {
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  readonly items = signal<NotificationView[]>([]);
  readonly help = signal<MyHelpRequest[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly helpLabel = HELP_STATUS_LABEL;

  constructor() {
    // Live: when a notification arrives while the inbox is open, refresh the list.
    effect(() => { if (this.store.lastNotification()) this.load(false); });
  }

  ngOnInit() { this.load(); }

  async load(showSpinner = true) {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    try {
      const [n, h] = await Promise.all([firstValueFrom(this.api.notifications()), firstValueFrom(this.api.myHelp())]);
      this.items.set(n);
      this.help.set(h.slice(0, 5));
    } catch (e) { this.error.set(errorMessage(e)); }
    finally { this.loading.set(false); }
  }

  async refresh(ev: CustomEvent) {
    await Promise.all([this.load(false), this.store.refreshAlerts()]);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  async open(n: NotificationView) {
    if (!n.read) {
      this.items.update((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      this.store.unread.update((c) => Math.max(0, c - 1));
      firstValueFrom(this.api.markRead(n.id)).catch(() => undefined);
    }
    if (n.refType === 'report' && n.refId) this.router.navigate(['/reports', n.refId]);
  }

  async readAll() {
    await firstValueFrom(this.api.markAllRead()).catch(() => undefined);
    this.items.update((l) => l.map((x) => ({ ...x, read: true })));
    this.store.unread.set(0);
  }
}
