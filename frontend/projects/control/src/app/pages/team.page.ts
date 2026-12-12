import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, AssignmentView, AuthService, IconComponent, MemberStatus, MemberView, Role, TeamKind, TeamView, TimeAgoPipe, ToastService, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

const KIND_ICON: Record<TeamKind, string> = { COMMAND: 'radio', MEDICAL: 'heart-pulse', SECURITY: 'shield-check', OPERATIONS: 'users', INFO: 'info' };
const STATUS_LABEL: Record<MemberStatus, string> = { AVAILABLE: 'Available', BUSY: 'Busy', OFF_DUTY: 'Off duty' };
const NEXT_STEP: Record<string, { status: string; label: string } | null> = {
  ASSIGNED: { status: 'EN_ROUTE', label: 'On my way' }, EN_ROUTE: { status: 'ON_SITE', label: 'Arrived' }, ON_SITE: { status: 'COMPLETED', label: 'Done' },
};

@Component({
  selector: 'sw-team',
  imports: [FormsModule, IconComponent, TimeAgoPipe, RouterLink],
  template: `
    <div class="page">
      <div class="page-title"><div><p class="eyebrow">Staff on the ground</p><h1>Team</h1>
        <p>{{ totals().available }} available · {{ totals().busy }} busy · {{ totals().off }} off duty</p></div></div>

      @if (mine().length) {
        <section class="panel card mine">
          <div class="card-head"><h2><sw-icon name="clipboard-list" [size]="16" /> My assignments</h2></div>
          @for (a of mine(); track a.id) {
            <div class="asg">
              <span class="chip cyan sm">{{ a.status.replace('_', ' ').toLowerCase() }}</span>
              @if (a.reportId) { <a [routerLink]="['/incidents', a.reportId]">Incident report</a> } @else { <a routerLink="/help" [queryParams]="{ id: a.helpRequestId }">Help request</a> }
              <small class="faint">assigned {{ a.assignedAt | ago }}</small>
              <span class="grow"></span>
              @if (next(a.status); as n) { <button class="btn primary sm" (click)="advance(a, n.status)">{{ n.label }}</button> }
              <button class="btn ghost sm" (click)="advance(a, 'CANCELLED')">Can't take it</button>
            </div>
          }
        </section>
      }

      @if (tempPassword(); as t) {
        <div class="panel temp" role="alert">
          <sw-icon name="lock" [size]="18" />
          <div><b>Account created for {{ t.email }}</b>
            <p>Temporary password (shown once — share it securely; they should change it at first sign-in):</p>
            <code class="mono">{{ t.password }}</code></div>
          <button class="btn sm" (click)="copy(t.password)">Copy</button>
          <button class="btn ghost sm" (click)="tempPassword.set(null)" aria-label="Dismiss"><sw-icon name="x" [size]="14" /></button>
        </div>
      }

      @if (loading()) { <div class="grid teams">@for (i of [1,2,3]; track i) { <div class="panel skeleton" style="height: 260px"></div> }</div> }
      @else if (error()) { <div class="panel empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div> }
      @else {
        <div class="grid teams">
          @for (t of teams(); track t.id) {
            <section class="panel card team">
              <div class="card-head">
                <h2><span class="ti"><sw-icon [name]="icon[t.kind]" [size]="15" /></span> {{ t.name }}</h2>
                <span class="sub">{{ avail(t) }}/{{ t.members.length }} available</span>
              </div>
              <ul>
                @for (m of t.members; track m.id) {
                  <li>
                    <span class="av" [class]="'av s-' + m.status">{{ m.name.charAt(0) }}</span>
                    <div class="who"><b>{{ m.name }}@if (m.you) { <small class="chip sm">you</small> }</b>
                      <small class="faint">{{ m.title ?? roleName(m.role) }}@if (m.activeAssignments) { · {{ m.activeAssignments }} active }</small></div>
                    @if (m.you || isManager()) {
                      <select class="input st" [ngModel]="m.status" (ngModelChange)="setStatus(m, $event)" [attr.aria-label]="'Status for ' + m.name">
                        @for (s of statuses; track s) { <option [value]="s">{{ statusLabel[s] }}</option> }
                      </select>
                    } @else { <span class="chip sm" [class.green]="m.status === 'AVAILABLE'" [class.yellow]="m.status === 'BUSY'">{{ statusLabel[m.status] }}</span> }
                    @if (isManager() && !m.you) { <button class="btn ghost sm rm" (click)="remove(m)" [attr.aria-label]="'Remove ' + m.name" title="Remove from team"><sw-icon name="x" [size]="14" /></button> }
                  </li>
                } @empty { <li class="faint">No members yet.</li> }
              </ul>
              @if (isManager()) {
                @if (adding() === t.id) {
                  <form class="add" (ngSubmit)="add(t)">
                    <input class="input" name="n" [ngModel]="form.name()" (ngModelChange)="form.name.set($event)" placeholder="Full name" maxlength="60" required />
                    <input class="input" name="e" type="email" [ngModel]="form.email()" (ngModelChange)="form.email.set($event)" placeholder="Email" maxlength="254" required />
                    <input class="input" name="t" [ngModel]="form.title()" (ngModelChange)="form.title.set($event)" placeholder="Title (e.g. Steward)" maxlength="60" />
                    <select class="input" name="r" [ngModel]="form.role()" (ngModelChange)="form.role.set($event)"><option value="STAFF">Staff</option><option value="MANAGER">Manager</option></select>
                    <div class="row"><button class="btn ghost sm" type="button" (click)="adding.set(null)">Cancel</button>
                      <button class="btn primary sm" type="submit" [disabled]="!formValid() || busy()">Add member</button></div>
                  </form>
                } @else { <button class="btn ghost sm addbtn" (click)="startAdd(t.id)"><sw-icon name="user-plus" [size]="14" /> Add member</button> }
              }
            </section>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .teams { grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); }
    .mine { margin-bottom: 16px; border-color: rgba(214, 243, 60, .3); }
    .asg { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid var(--sw-line); font-size: 13.5px; }
    .grow { flex: 1; }
    .temp { display: flex; gap: 14px; align-items: flex-start; padding: 16px; margin-bottom: 16px; border-color: rgba(255,201,61,.4); background: rgba(255,201,61,.06); }
    .temp p { font-size: 13px; color: var(--sw-text-2); margin: 4px 0 8px; } .temp code { font-size: 16px; padding: 4px 10px; border-radius: 12px; background: rgba(0,0,0,.35); user-select: all; }
    .temp div { flex: 1; }
    .ti { width: 28px; height: 28px; border-radius: 50%; display: inline-grid; place-items: center; background: var(--sw-surface-3); color: var(--sw-cyan); }
    ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; }
    li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--sw-line); }
    .av { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; background: var(--sw-surface-3); position: relative; flex: none; }
    .av::after { content: ''; position: absolute; right: -2px; bottom: -2px; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--sw-surface); background: var(--sw-text-3); }
    .av.s-AVAILABLE::after { background: var(--sw-green); } .av.s-BUSY::after { background: var(--sw-yellow); }
    .who { flex: 1; min-width: 0; display: flex; flex-direction: column; } .who b { font-size: 13.5px; display: flex; gap: 6px; align-items: center; } .who small { font-size: 12px; }
    .chip.sm { font-size: 10.5px; padding: 1px 7px; height: auto; }
    .st { height: 30px; font-size: 12.5px; padding: 0 6px; }
    .rm { padding: 0 6px; }
    .addbtn { margin-top: 10px; }
    .add { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; } .row { display: flex; justify-content: flex-end; gap: 8px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly icon = KIND_ICON;
  readonly statusLabel = STATUS_LABEL;
  readonly statuses: MemberStatus[] = ['AVAILABLE', 'BUSY', 'OFF_DUTY'];
  readonly teams = signal<TeamView[]>([]);
  readonly mine = signal<AssignmentView[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly adding = signal<string | null>(null);
  readonly tempPassword = signal<{ email: string; password: string } | null>(null);
  readonly form = { name: signal(''), email: signal(''), title: signal(''), role: signal<Role>('STAFF') };
  readonly isManager = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));
  readonly formValid = computed(() => this.form.name().trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.form.email().trim()));
  readonly totals = computed(() => {
    const all = this.teams().flatMap((t) => t.members);
    return { available: all.filter((m) => m.status === 'AVAILABLE').length, busy: all.filter((m) => m.status === 'BUSY').length, off: all.filter((m) => m.status === 'OFF_DUTY').length };
  });

  constructor() {
    effect(() => { this.store.teamVersion(); this.store.festivalId(); untracked(() => this.load()); });
  }

  async load() {
    const fid = this.store.festivalId();
    if (!fid) return;
    try {
      const [t, a] = await Promise.all([firstValueFrom(this.api.teams(fid)), firstValueFrom(this.api.myAssignments()).catch(() => [])]);
      this.teams.set(t); this.mine.set(a); this.error.set(null);
    } catch (e) { this.error.set(errorMessage(e)); }
    finally { this.loading.set(false); }
  }

  avail(t: TeamView) { return t.members.filter((m) => m.status === 'AVAILABLE').length; }
  roleName(r: Role) { return r === 'MANAGER' ? 'Manager' : r === 'ADMIN' ? 'Administrator' : 'Staff'; }
  next(s: string) { return NEXT_STEP[s] ?? null; }

  async setStatus(m: MemberView, s: MemberStatus) {
    try { await firstValueFrom(this.api.updateMember(m.id, { status: s })); this.load(); }
    catch (e) { this.toast.error('Could not change status', errorMessage(e)); this.load(); }
  }

  async remove(m: MemberView) {
    if (!confirm(`Remove ${m.name} from the team? Their open assignments will be cancelled.`)) return;
    try { await firstValueFrom(this.api.removeMember(m.id)); this.toast.success(`${m.name} removed`); this.load(); }
    catch (e) { this.toast.error('Could not remove member', errorMessage(e)); }
  }

  startAdd(teamId: string) { this.adding.set(teamId); this.form.name.set(''); this.form.email.set(''); this.form.title.set(''); this.form.role.set('STAFF'); }

  async add(t: TeamView) {
    if (!this.formValid()) return;
    this.busy.set(true);
    try {
      const email = this.form.email().trim().toLowerCase();
      const res = await firstValueFrom(this.api.addMember(t.id, { email, displayName: this.form.name().trim(), title: this.form.title().trim(), role: this.form.role() }));
      if (res.temporaryPassword) this.tempPassword.set({ email, password: res.temporaryPassword });
      else this.toast.success('Existing account added to the team');
      this.adding.set(null);
      this.load();
    } catch (e) { this.toast.error('Could not add member', errorMessage(e)); }
    finally { this.busy.set(false); }
  }

  async advance(a: AssignmentView, status: string) {
    try { await firstValueFrom(this.api.updateIntervention(a.id, status)); this.load(); }
    catch (e) { this.toast.error('Could not update assignment', errorMessage(e)); }
  }

  copy(text: string) { navigator.clipboard?.writeText(text).then(() => this.toast.success('Copied')).catch(() => undefined); }
}
