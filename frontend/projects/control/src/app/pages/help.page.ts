import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, HELP_STATUS_LABEL, IconComponent, OpsHelpRequest, TeamView, TimeAgoPipe, ToastService, errorMessage, REQUESTED_TEAM_LABEL, RequestedTeam } from '@sw/shared';
import { FestivalMapComponent, MapPin } from '@sw/shared/map';
import { OpsStore } from '../core/ops.store';

@Component({
  selector: 'sw-help-requests',
  imports: [FormsModule, IconComponent, TimeAgoPipe, FestivalMapComponent],
  template: `
    <div class="page wide">
      <div class="page-title">
        <div><p class="eyebrow">On-site assistance</p><h1>Help requests</h1>
          <p>Participants who asked staff to come to them. Life-threatening emergencies go to 112 first.</p></div>
        <div class="actions">
          <div class="seg">
            <button [class.on]="filter() === 'ACTIVE'" (click)="filter.set('ACTIVE')">Active ({{ activeCount() }})</button>
            <button [class.on]="filter() === 'RESOLVED'" (click)="filter.set('RESOLVED')">Resolved</button>
          </div>
        </div>
      </div>

      <div class="layout">
        <div class="cards">
          @if (loading()) { @for (i of [1,2,3]; track i) { <div class="panel skeleton" style="height: 150px"></div> } }
          @else if (error()) { <div class="panel empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div> }
          @else {
            @for (h of visible(); track h.id) {
              <article class="panel req" [class.sel]="selectedId() === h.id" [class.crit]="h.priority === 'CRITICAL' || h.priority === 'HIGH'" (click)="select(h)">
                <header>
                  <span [class]="'prio ' + h.priority">{{ h.priority }}</span>
                  <b>{{ h.kindLabel }}</b>
                  <span class="chip sm" [class.yellow]="h.status === 'RECEIVED'" [class.cyan]="h.status === 'ASSIGNED'" [class.green]="h.status === 'RESOLVED'">{{ label[h.status] }}</span>
                  @if (h.requestedTeam) { <span class="chip sm want" [class]="'chip sm want ' + h.requestedTeam.toLowerCase()"><sw-icon [name]="teamIcon[h.requestedTeam]" [size]="11" /> {{ teamLabel[h.requestedTeam] }}</span> }
                  @if (h.requesterVerified) { <span class="chip sm green" title="Ticket verified in the app"><sw-icon name="badge-check" [size]="11" /> ticket</span> }
                  @if (h.demoData) { <span class="chip sm">demo</span> }
                  <time class="faint">{{ h.createdAt | ago }}</time>
                </header>
                <p class="who"><sw-icon name="user" [size]="13" /> {{ h.requesterName }} · <sw-icon name="map-pin" [size]="13" /> {{ h.zoneName ?? 'Zone unknown' }}
                  @if (h.locationShared) { <span class="chip cyan sm"><sw-icon name="locate" [size]="11" /> precise location</span> }</p>
                @if (h.description) { <p class="desc">“{{ h.description }}”</p> }
                @if (h.assignee || h.assignedTeam) { <p class="as"><sw-icon name="shield-check" [size]="13" /> {{ h.assignee?.name ?? '' }}{{ h.assignee ? ' · ' : '' }}{{ h.assignedTeam }} team</p> }
                @if (h.resolutionNote) { <p class="as green"><sw-icon name="circle-check" [size]="13" /> {{ h.resolutionNote }}</p> }

                @if (selectedId() === h.id && h.status !== 'RESOLVED') {
                  <div class="acts" (click)="$event.stopPropagation()">
                    <div class="row">
                      <select class="input grow" [ngModel]="team()" (ngModelChange)="team.set($event); member.set('')" aria-label="Team">
                        <option value="">Team…</option>
                        @for (t of teams(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }
                      </select>
                      <select class="input grow" [ngModel]="member()" (ngModelChange)="member.set($event)" aria-label="Staff member">
                        <option value="">Any member</option>
                        @for (m of teamMembers(); track m.id) { <option [value]="m.id" [disabled]="m.status === 'OFF_DUTY'">{{ m.name }} · {{ m.status.toLowerCase().replace('_', ' ') }}</option> }
                      </select>
                      <button class="btn primary" (click)="assign(h)" [disabled]="(!team() && !member()) || busy()">Dispatch</button>
                    </div>
                    <div class="row">
                      <input class="input grow" [ngModel]="message()" (ngModelChange)="message.set($event)" maxlength="500" placeholder="Message the participant (e.g. 'Stay by the water point, a medic is coming')" aria-label="Message to participant" />
                      <button class="btn" (click)="send(h)" [disabled]="!message().trim() || busy()"><sw-icon name="send" [size]="14" /></button>
                    </div>
                    <div class="row">
                      <input class="input grow" [ngModel]="note()" (ngModelChange)="note.set($event)" maxlength="500" placeholder="Resolution note (optional, shared with participant)" aria-label="Resolution note" />
                      <button class="btn" (click)="resolve(h)" [disabled]="busy()"><sw-icon name="check" [size]="14" /> Resolve</button>
                    </div>
                  </div>
                }
              </article>
            } @empty {
              <div class="panel empty"><sw-icon name="circle-check" [size]="28" /><p class="title">{{ filter() === 'ACTIVE' ? 'No one is waiting for help' : 'No resolved requests yet' }}</p></div>
            }
          }
        </div>
        <aside class="panel mapbox">
          @if (store.bundle(); as b) {
            <sw-festival-map [bundle]="b" [crowd]="store.crowd()" [pins]="pins()" [pitch]="30" [showVenues]="true" [compact]="true" (pinSelected)="pick($event)" />
          }
          <p class="note"><sw-icon name="lock" [size]="12" /> Precise locations are visible only while a request is open and are deleted 24 h after resolution.</p>
        </aside>
      </div>
    </div>
  `,
  styles: [`
    .chip.want.medical { color: #ffb3c1; background: rgba(255, 92, 120, .14); } .chip.want.security { color: #b9d0ff; background: rgba(110, 160, 255, .14); }
    .chip.want.operations { color: #ffd59a; background: rgba(255, 185, 70, .14); } .chip.want.info { color: #eaff8a; background: rgba(214, 243, 60, .12); }
    .page.wide { max-width: none; }
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 460px; gap: 16px; align-items: start; }
    .cards { display: flex; flex-direction: column; gap: 10px; }
    .req { padding: 14px 16px; cursor: pointer; transition: border-color .15s; }
    .req:hover { border-color: var(--sw-line-strong); }
    .req.crit { border-left: 3px solid var(--sw-red); }
    .req.sel { border-color: rgba(214, 243, 60, .45); }
    header { display: flex; align-items: center; gap: 8px 10px; flex-wrap: wrap; } header b { font-size: 15px; } header time { margin-left: auto; font-size: 12px; }
    .who { flex-wrap: wrap; }
    @media (max-width: 640px) { .acts .row { flex-wrap: wrap; } .acts .row .grow { flex-basis: 100%; } .mapbox { height: 320px; } }
    .chip.sm { font-size: 11px; padding: 1px 7px; height: auto; display: inline-flex; gap: 4px; align-items: center; }
    .who, .as { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--sw-text-2); margin-top: 8px; flex-wrap: wrap; }
    .as.green { color: #7ff0c2; }
    .desc { font-size: 14px; margin-top: 8px; }
    .acts { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sw-line); cursor: default; }
    .row { display: flex; gap: 8px; } .grow { flex: 1; min-width: 0; }
    .mapbox { position: sticky; top: 76px; height: calc(100vh - 110px); padding: 0; overflow: hidden; display: flex; flex-direction: column; }
    .mapbox sw-festival-map { flex: 1; position: relative; }
    .note { font-size: 11.5px; color: var(--sw-text-3); padding: 10px 12px; display: flex; gap: 6px; align-items: center; border-top: 1px solid var(--sw-line); }
    @media (max-width: 1100px) { .layout { grid-template-columns: 1fr; } .mapbox { position: static; height: 420px; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelpRequestsPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly id = input<string>();
  readonly label = HELP_STATUS_LABEL;
  readonly list = signal<OpsHelpRequest[]>([]);
  readonly teams = signal<TeamView[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly filter = signal<'ACTIVE' | 'RESOLVED'>('ACTIVE');
  readonly selectedId = signal<string | null>(null);
  readonly team = signal('');
  readonly teamLabel = REQUESTED_TEAM_LABEL;
  readonly teamIcon: Record<RequestedTeam, string> = { MEDICAL: 'stethoscope', SECURITY: 'shield-check', OPERATIONS: 'hard-hat', INFO: 'info' };
  readonly member = signal('');
  readonly message = signal('');
  readonly note = signal('');
  readonly busy = signal(false);

  readonly activeCount = computed(() => this.list().filter((h) => h.status !== 'RESOLVED').length);
  readonly visible = computed(() => {
    const rank = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;
    return this.list().filter((h) => (this.filter() === 'ACTIVE' ? h.status !== 'RESOLVED' : h.status === 'RESOLVED'))
      .sort((a, b) => (this.filter() === 'ACTIVE' ? rank[a.priority] - rank[b.priority] : 0) || b.createdAt.localeCompare(a.createdAt));
  });
  readonly teamMembers = computed(() => this.teams().find((t) => t.id === this.team())?.members ?? this.teams().flatMap((t) => t.members));
  readonly pins = computed<MapPin[]>(() => this.list().filter((h) => h.status !== 'RESOLVED' && h.lat != null && h.lng != null)
    .map((h) => ({ id: h.id, lat: h.lat!, lng: h.lng!, kind: 'help' as const, priority: h.priority, label: h.kindLabel })));

  constructor() {
    effect(() => { const id = this.id(); if (id) untracked(() => this.selectedId.set(id)); });
    effect(() => { this.store.helpVersion(); untracked(() => this.load()); });
    effect(() => { this.store.teamVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => firstValueFrom(this.api.teams(fid)).then((t) => this.teams.set(t)).catch(() => undefined)); });
  }

  async load() {
    const fid = this.store.festivalId();
    if (!fid) return;
    try { this.list.set(await firstValueFrom(this.api.opsHelp(fid))); this.error.set(null); }
    catch (e) { this.error.set(errorMessage(e)); }
    finally { this.loading.set(false); }
  }

  select(h: OpsHelpRequest) {
    if (this.selectedId() === h.id) return;
    // Pre-select the team the participant asked for, so dispatching is one click.
    const wanted = h.requestedTeam ? this.teams().find((t) => t.kind === h.requestedTeam)?.id : undefined;
    this.selectedId.set(h.id); this.team.set(h.assignedTeamId ?? wanted ?? ''); this.member.set(''); this.message.set(''); this.note.set('');
  }
  pick(p: MapPin) { const h = this.list().find((x) => x.id === p.id); if (h) { this.filter.set('ACTIVE'); this.select(h); } }

  private async run(fn: () => Promise<unknown>, ok: string) {
    this.busy.set(true);
    try { await fn(); this.toast.success(ok); await this.load(); }
    catch (e) { this.toast.error('Action failed', errorMessage(e)); }
    finally { this.busy.set(false); }
  }
  assign(h: OpsHelpRequest) { this.run(() => firstValueFrom(this.api.assignHelp(h.id, { teamId: this.team() || null, memberId: this.member() || null })), 'Dispatched — the participant was notified'); }
  send(h: OpsHelpRequest) { const m = this.message().trim(); this.run(async () => { await firstValueFrom(this.api.messageHelp(h.id, m)); this.message.set(''); }, 'Message sent'); }
  resolve(h: OpsHelpRequest) { this.run(() => firstValueFrom(this.api.resolveHelp(h.id, this.note().trim() || null)), 'Request resolved'); }
}
