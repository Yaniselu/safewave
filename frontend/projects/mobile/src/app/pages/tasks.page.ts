import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import {
  ApiService, AuthService, IconComponent, InterventionStatus, MemberStatus, MemberView, OpsHelpRequest, REQUESTED_TEAM_LABEL,
  StaffTask, TeamView, TimeAgoPipe, ToastService, errorMessage,
} from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

const STEPS: { status: InterventionStatus; label: string }[] = [
  { status: 'ASSIGNED', label: 'Assigned' },
  { status: 'EN_ROUTE', label: 'On my way' },
  { status: 'ON_SITE', label: 'On site' },
  { status: 'COMPLETED', label: 'Resolved' },
];
const QUICK_NOTES = ['Treated on site', 'Escorted to the medical tent', 'Situation calmed down', 'Reunited with their group', 'Fixed', 'No one found at the spot'];

/**
 * Staff on their phone: what they were sent to, where and who; one tap for "on my way",
 * "on site" and "resolved" (which closes the report or help request for everyone).
 */
@Component({
  selector: 'sw-tasks',
  imports: [IonContent, IonRefresher, IonRefresherContent, FormsModule, RouterLink, IconComponent, TimeAgoPipe],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="page-pad">
        <header class="head rise">
          <div>
            <p class="eyebrow">{{ me()?.title ?? 'Festival staff' }}{{ myTeam() ? ' · ' + myTeam()!.name : '' }}</p>
            <h1>Field tasks</h1>
          </div>
          <a class="round" routerLink="/inbox" aria-label="Inbox"><sw-icon name="bell" [size]="19" />@if (store.unread() > 0) { <i></i> }</a>
        </header>

        @if (me(); as m) {
          <div class="duty rise" style="--d: 1" role="radiogroup" aria-label="My status">
            @for (s of duty; track s.key) {
              <button type="button" role="radio" [attr.aria-checked]="m.status === s.key" [class.on]="m.status === s.key" [class]="s.key.toLowerCase()" (click)="setDuty(s.key)" [disabled]="busy()">
                <span class="d"></span>{{ s.label }}
              </button>
            }
          </div>
        }

        <div class="stats rise" style="--d: 2">
          <div><b>{{ tasks().length }}</b><small>assigned to me</small></div>
          <div><b>{{ waiting().length }}</b><small>waiting for {{ myTeam() ? teamLabel(myTeam()!.kind) : 'staff' }}</small></div>
          <div><b>{{ resolvedToday() }}</b><small>resolved by me</small></div>
        </div>

        <h2 class="section">Assigned to me</h2>
        @if (loading()) {
          <div class="skeleton" style="height: 170px"></div>
        } @else {
          @for (t of tasks(); track t.id; let i = $index) {
            <article class="task panel rise" [style.--d]="i" [class.leaving]="leaving() === t.id" [class]="'task panel rise p-' + t.priority.toLowerCase()">
              <div class="top">
                <span class="ico" [class.help]="t.type === 'help'"><sw-icon [name]="t.type === 'help' ? 'hand-heart' : 'triangle-alert'" [size]="18" /></span>
                <div class="tt">
                  <b>{{ t.title }}</b>
                  <small>{{ t.zoneName ?? 'Location shared' }} · {{ t.createdAt | ago }}</small>
                </div>
                <span [class]="'prio ' + t.priority">{{ t.priority }}</span>
              </div>
              @if (t.detail) { <p class="detail">“{{ t.detail }}”</p> }
              @if (t.personName) { <p class="who"><sw-icon name="user" [size]="13" /> {{ t.personName }}</p> }

              <ol class="steps" aria-label="Progress">
                @for (s of steps; track s.status; let k = $index) {
                  <li [class.done]="stepIndex(t.status) >= k" [class.now]="stepIndex(t.status) === k"><span></span>{{ s.label }}</li>
                }
              </ol>

              @if (resolving() === t.id) {
                <div class="resolve">
                  <label for="note-{{ t.id }}">What did you do? <span class="faint">(the person sees this)</span></label>
                  <textarea id="note-{{ t.id }}" rows="2" maxlength="500" [ngModel]="note()" (ngModelChange)="note.set($event)" placeholder="e.g. Treated for heat exhaustion, now resting in the shade"></textarea>
                  <div class="quick">@for (q of quick; track q) { <button type="button" (click)="note.set(q)">{{ q }}</button> }</div>
                  <div class="row">
                    <button type="button" class="btn" (click)="resolving.set(null)">Cancel</button>
                    <button type="button" class="btn primary grow sheen" (click)="resolve(t)" [disabled]="busy()"><sw-icon name="circle-check-big" [size]="17" /> Mark as resolved</button>
                  </div>
                </div>
              } @else {
                <div class="row">
                  @if (t.lat !== null && t.lng !== null) {
                    <button type="button" class="btn round" (click)="showOnMap(t)" aria-label="Show on map"><sw-icon name="map-pinned" [size]="17" /></button>
                  }
                  @switch (t.status) {
                    @case ('ASSIGNED') { <button type="button" class="btn light grow" (click)="advance(t, 'EN_ROUTE')" [disabled]="busy()"><sw-icon name="navigation-2" [size]="16" /> On my way</button> }
                    @case ('EN_ROUTE') { <button type="button" class="btn light grow" (click)="advance(t, 'ON_SITE')" [disabled]="busy()"><sw-icon name="map-pin" [size]="16" /> I'm on site</button> }
                  }
                  <button type="button" class="btn primary grow sheen" (click)="startResolve(t)"><sw-icon name="check" [size]="16" /> Resolved</button>
                </div>
              }
            </article>
          } @empty {
            <div class="clear panel rise">
              <span class="float"><sw-icon name="circle-check-big" [size]="34" /></span>
              <b>All clear</b>
              <p class="faint">Nothing assigned to you right now. New tasks appear here and in your inbox.</p>
            </div>
          }
        }

        @if (waiting().length) {
          <h2 class="section">Waiting for {{ myTeam() ? teamLabel(myTeam()!.kind) : 'staff' }}</h2>
          @for (h of waiting(); track h.id; let i = $index) {
            <article class="wait panel rise" [style.--d]="i">
              <span [class]="'prio ' + h.priority">{{ h.priority }}</span>
              <div class="tt"><b>{{ h.kindLabel }}</b><small>{{ h.zoneName ?? 'Zone unknown' }} · {{ h.createdAt | ago }}</small>
                @if (h.description) { <p class="detail">“{{ h.description }}”</p> }</div>
              <button type="button" class="btn primary sm" (click)="take(h)" [disabled]="busy() || !me() || me()!.status === 'OFF_DUTY'">I'm on it</button>
            </article>
          }
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .head { display: flex; align-items: flex-end; justify-content: space-between; padding: 6px 2px 14px; h1 { font-size: 28px; font-weight: 600; } }
    .round { position: relative; width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; color: var(--sw-text);
      background: var(--sw-surface); border: 1px solid var(--sw-line); backdrop-filter: var(--sw-glass-blur);
      i { position: absolute; top: 11px; right: 12px; width: 8px; height: 8px; border-radius: 50%; background: var(--sw-red); box-shadow: 0 0 0 2px #1a1b1d; } }
    .duty { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 4px; border-radius: 999px; background: var(--sw-surface); border: 1px solid var(--sw-line);
      button { height: 38px; border: 0; border-radius: 999px; background: transparent; color: var(--sw-text-2); font-weight: 580; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 7px; cursor: pointer; transition: background .25s var(--sw-ease), color .2s; }
      .d { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
      .available .d { color: var(--sw-green); } .busy .d { color: var(--sw-yellow); } .off_duty .d { color: var(--sw-text-3); }
      button.on { background: var(--sw-pill); color: var(--sw-pill-ink); } }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 14px 0 6px;
      div { padding: 12px; border-radius: 20px; background: var(--sw-surface); border: 1px solid var(--sw-line); display: flex; flex-direction: column; gap: 2px; }
      b { font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; } small { font-size: 11.5px; color: var(--sw-text-3); line-height: 1.25; } }
    .section { font-size: 15px; margin: 22px 2px 10px; color: var(--sw-text-2); font-weight: 560; }
    .task { padding: 14px; margin-bottom: 10px; border-radius: 26px; display: flex; flex-direction: column; gap: 10px; transition: transform .45s var(--sw-ease), opacity .45s;
      &.p-critical { border-color: rgba(255, 77, 109, .5); box-shadow: 0 0 0 1px rgba(255, 77, 109, .2), var(--sw-shadow); }
      &.leaving { transform: translateX(110%) rotate(4deg); opacity: 0; } }
    .top { display: flex; align-items: center; gap: 10px; }
    .ico { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; flex: none; background: rgba(255, 201, 61, .16); color: var(--sw-yellow);
      &.help { background: rgba(214, 243, 60, .16); color: var(--sw-lime); } }
    .tt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; b { font-size: 15px; } small { font-size: 12px; color: var(--sw-text-3); } }
    .detail { font-size: 13.5px; color: var(--sw-text-2); line-height: 1.4; }
    .who { font-size: 12.5px; color: var(--sw-text-3); display: flex; align-items: center; gap: 6px; }
    .prio { font-size: 10.5px; font-weight: 700; letter-spacing: .05em; padding: 4px 9px; border-radius: 999px; background: var(--sw-surface-2); color: var(--sw-text-2);
      &.HIGH { background: rgba(255, 138, 61, .16); color: #ffb684; } &.CRITICAL { background: rgba(255, 77, 109, .18); color: #ff9db0; } &.MEDIUM { background: rgba(255, 201, 61, .14); color: #ffd97a; } }
    .steps { list-style: none; display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 0; margin: 2px 0;
      li { display: flex; flex-direction: column; gap: 6px; font-size: 10.5px; color: var(--sw-text-3); }
      span { height: 4px; border-radius: 99px; background: var(--sw-surface-3); position: relative; overflow: hidden; }
      span::after { content: ''; position: absolute; inset: 0; background: var(--sw-lime); transform: scaleX(0); transform-origin: left; transition: transform .6s var(--sw-ease); }
      li.done { color: var(--sw-text-2); span::after { transform: scaleX(1); } }
      li.now { color: var(--sw-text); font-weight: 600; } }
    .row { display: flex; gap: 8px; align-items: center; .grow { flex: 1; } }
    .btn.round { width: 40px; padding: 0; flex: none; }
    .btn.sm { height: 34px; padding: 0 14px; font-size: 13px; }
    .resolve { display: flex; flex-direction: column; gap: 8px; animation: sw-rise .4s var(--sw-ease);
      label { font-size: 13px; color: var(--sw-text-2); } textarea { resize: none; } }
    .quick { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; &::-webkit-scrollbar { display: none; }
      button { flex: none; height: 30px; padding: 0 11px; border-radius: 999px; border: 1px dashed var(--sw-line-strong); background: transparent; color: var(--sw-text-2); font-size: 12px; cursor: pointer; } }
    .clear { padding: 26px 18px; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; border-radius: 26px;
      span { width: 66px; height: 66px; border-radius: 50%; display: grid; place-items: center; background: rgba(47, 224, 155, .14); color: var(--sw-green); }
      b { font-size: 17px; } p { font-size: 13px; max-width: 260px; } }
    .wait { display: flex; gap: 10px; align-items: flex-start; padding: 12px 12px 12px 14px; border-radius: 22px; margin-bottom: 8px;
      .prio { margin-top: 3px; } .tt { gap: 3px; } .detail { font-size: 12.5px; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TasksPage implements OnInit {
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly steps = STEPS;
  readonly quick = QUICK_NOTES;
  readonly duty: { key: MemberStatus; label: string }[] = [
    { key: 'AVAILABLE', label: 'Available' }, { key: 'BUSY', label: 'Busy' }, { key: 'OFF_DUTY', label: 'Off duty' },
  ];
  readonly tasks = signal<StaffTask[]>([]);
  readonly teams = signal<TeamView[]>([]);
  readonly help = signal<OpsHelpRequest[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly resolving = signal<string | null>(null);
  readonly leaving = signal<string | null>(null);
  readonly note = signal('');
  readonly resolvedToday = signal(0);

  readonly me = computed<MemberView | null>(() => this.teams().flatMap((t) => t.members).find((m) => m.you) ?? null);
  readonly myTeam = computed(() => this.teams().find((t) => t.members.some((m) => m.you)) ?? null);
  /** Open help requests nobody took yet, for my team (or everyone's, for managers). */
  readonly waiting = computed(() => {
    const kind = this.myTeam()?.kind;
    return this.help().filter((h) => h.status === 'RECEIVED' && (!kind || kind === 'COMMAND' || h.requestedTeam === kind)).slice(0, 8);
  });

  constructor() {
    const timer = setInterval(() => { if (!document.hidden) this.load(); }, 15000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  ngOnInit() { this.load(); }

  teamLabel(kind: string) { return (REQUESTED_TEAM_LABEL as Record<string, string>)[kind]?.toLowerCase() ?? 'command'; }
  stepIndex(s: InterventionStatus) { return STEPS.findIndex((x) => x.status === s); }

  async load() {
    const fid = this.auth.user()?.selectedFestivalId;
    if (!fid) return;
    try {
      const [tasks, teams, help] = await Promise.all([
        firstValueFrom(this.api.myTasks()), firstValueFrom(this.api.teams(fid)), firstValueFrom(this.api.opsHelp(fid)).catch(() => []),
      ]);
      this.tasks.set(tasks);
      this.teams.set(teams);
      this.help.set(help);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async refresh(ev: Event) {
    await this.load();
    (ev.target as HTMLIonRefresherElement).complete();
  }

  async advance(t: StaffTask, status: InterventionStatus) {
    await this.run(async () => {
      await firstValueFrom(this.api.updateIntervention(t.id, status));
      this.tasks.update((l) => l.map((x) => (x.id === t.id ? { ...x, status } : x)));
      navigator.vibrate?.(15);
    });
  }

  startResolve(t: StaffTask) { this.note.set(''); this.resolving.set(t.id); }

  async resolve(t: StaffTask) {
    await this.run(async () => {
      await firstValueFrom(this.api.resolveTask(t.id, this.note().trim() || null));
      this.resolving.set(null);
      this.leaving.set(t.id);
      navigator.vibrate?.([30, 40, 60]);
      this.toast.success('Resolved. Thank you!');
      this.resolvedToday.update((n) => n + 1);
      setTimeout(() => { this.tasks.update((l) => l.filter((x) => x.id !== t.id)); this.leaving.set(null); }, 450);
    });
  }

  async take(h: OpsHelpRequest) {
    const me = this.me();
    if (!me) return;
    await this.run(async () => {
      await firstValueFrom(this.api.assignHelp(h.id, { memberId: me.id }));
      this.toast.success('Assigned to you');
      await this.load();
    });
  }

  async setDuty(status: MemberStatus) {
    const me = this.me();
    if (!me || me.status === status) return;
    if (status === 'OFF_DUTY' && this.tasks().length && !confirm('Going off duty cancels your open assignments so the control room can reassign them. Continue?')) return;
    await this.run(async () => {
      const v = await firstValueFrom(this.api.updateMember(me.id, { status }));
      this.teams.update((ts) => ts.map((t) => ({ ...t, members: t.members.map((m) => (m.id === v.id ? { ...m, status: v.status } : m)) })));
      if (status === 'OFF_DUTY') await this.load();
    });
  }

  showOnMap(t: StaffTask) {
    this.router.navigate(['/map'], { queryParams: { lat: t.lat, lng: t.lng, label: t.title } });
  }

  private async run(fn: () => Promise<void>) {
    this.busy.set(true);
    try { await fn(); } catch (e) { this.toast.error(errorMessage(e)); } finally { this.busy.set(false); }
  }
}
