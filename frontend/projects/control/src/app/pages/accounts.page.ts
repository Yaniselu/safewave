import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AccountView, ApiService, AuthService, IconComponent, Role, TimeAgoPipe, ToastService, errorMessage } from '@sw/shared';

const ROLE_LABEL: Record<Role, string> = { PARTICIPANT: 'Participant', STAFF: 'Staff', MANAGER: 'Manager', ADMIN: 'Admin' };
const ROLE_HELP: Record<Role, string> = {
  PARTICIPANT: 'Uses the mobile app only.',
  STAFF: 'Sees incidents, help requests and their own tasks.',
  MANAGER: 'Runs the festival: assigns, publishes alerts, edits the line-up, closures and evacuation.',
  ADMIN: 'Everything a manager can do, plus accounts and the audit log.',
};

/** Account administration: create organiser accounts, change roles, disable access, reset passwords. */
@Component({
  selector: 'sw-accounts',
  imports: [FormsModule, IconComponent, TimeAgoPipe],
  template: `
    <div class="page">
      <div class="page-title">
        <div><p class="eyebrow">Administration</p><h1>Accounts</h1>
          <p>Who can sign in, and what they can do. Every change here is written to the audit log.</p></div>
        <div class="actions"><button class="btn primary" (click)="openNew()"><sw-icon name="user-plus" [size]="16" /> New account</button></div>
      </div>

      <div class="stats">
        <div class="panel st"><span class="eyebrow">Organisers</span><b class="mono">{{ list()?.organizers ?? '–' }}</b></div>
        <div class="panel st"><span class="eyebrow">Participants</span><b class="mono">{{ list()?.participants ?? '–' }}</b></div>
        <div class="panel st"><span class="eyebrow">Disabled</span><b class="mono">{{ disabledCount() }}</b></div>
      </div>

      <section class="panel card">
        <div class="filters">
          <label class="search"><sw-icon name="search" [size]="15" />
            <input [ngModel]="q()" (ngModelChange)="q.set($event); queue()" placeholder="Search name or e-mail" maxlength="80" aria-label="Search accounts" /></label>
          <div class="seg">
            <button [class.on]="role() === null" (click)="setRole(null)">All</button>
            @for (r of roles; track r) { <button [class.on]="role() === r" (click)="setRole(r)">{{ label[r] }}</button> }
          </div>
        </div>

        @if (loading() && !list()) {
          <div class="skeleton" style="height: 260px"></div>
        } @else if (error()) {
          <div class="empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
        } @else {
          <table class="table">
            <thead><tr><th>Name</th><th>Role</th><th>Teams</th><th>Last sign-in</th><th>Status</th><th class="num">Actions</th></tr></thead>
            <tbody>
              @for (a of list()?.accounts ?? []; track a.id) {
                <tr [class.off]="a.disabled">
                  <td><div class="who"><span class="av">{{ initials(a.name) }}</span><span><b>{{ a.name }} @if (a.id === me()) { <span class="chip lime">You</span> }</b><small class="faint">{{ a.email }}</small></span></div></td>
                  <td>
                    <select class="sel" [ngModel]="a.role" (ngModelChange)="changeRole(a, $event)" [disabled]="a.id === me() || busy()" [attr.aria-label]="'Role of ' + a.name">
                      @for (r of allRoles; track r) { <option [value]="r">{{ label[r] }}</option> }
                    </select>
                  </td>
                  <td>@for (t of a.teams; track t) { <span class="chip">{{ t }}</span> } @empty { <span class="faint">–</span> }</td>
                  <td>@if (a.lastLogin) { {{ a.lastLogin | ago }} } @else { <span class="faint">never</span> }</td>
                  <td>@if (a.disabled) { <span class="chip red">Disabled</span> } @else { <span class="chip green">Active</span> }</td>
                  <td class="num acts">
                    <button class="btn sm" (click)="reset(a)" [disabled]="busy() || a.id === me()" title="Reset password"><sw-icon name="key-round" [size]="14" /> Reset</button>
                    @if (a.disabled) { <button class="btn sm" (click)="toggle(a)" [disabled]="busy()"><sw-icon name="power" [size]="14" /> Enable</button> }
                    @else { <button class="btn sm danger" (click)="toggle(a)" [disabled]="busy() || a.id === me()"><sw-icon name="power" [size]="14" /> Disable</button> }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="6"><div class="empty"><p class="title">No accounts match</p></div></td></tr>
              }
            </tbody>
          </table>
          <p class="faint small">Showing up to 200 accounts. Disabling signs the person out everywhere. You cannot change your own role or disable yourself.</p>
        }
      </section>
    </div>

    @if (creating()) {
      <div class="modal-back" (click)="creating.set(false)">
        <form class="modal" (click)="$event.stopPropagation()" (ngSubmit)="create()">
          <h2><sw-icon name="user-plus" [size]="18" /> New account</h2>
          <label class="field"><span>Full name</span><input name="name" [(ngModel)]="form.name" maxlength="80" required /></label>
          <label class="field"><span>E-mail</span><input name="email" type="email" [(ngModel)]="form.email" maxlength="160" required /></label>
          <label class="field"><span>Role</span>
            <select name="role" [(ngModel)]="form.role">@for (r of allRoles; track r) { <option [value]="r">{{ label[r] }}</option> }</select>
            <span class="hint">{{ help[form.role] }}</span></label>
          <p class="faint small">A one-time password is generated. Share it with the person privately; they should change it after signing in.</p>
          @if (formError()) { <p class="err" role="alert">{{ formError() }}</p> }
          <div class="acts"><button type="button" class="btn" (click)="creating.set(false)">Cancel</button>
            <button class="btn primary" type="submit" [disabled]="busy() || !form.name.trim() || !form.email.includes('@')">Create</button></div>
        </form>
      </div>
    }

    @if (secret(); as s) {
      <div class="modal-back">
        <div class="modal" role="dialog" aria-modal="true">
          <h2><sw-icon name="key-round" [size]="18" /> Temporary password</h2>
          <p class="muted small">For <b>{{ s.name }}</b> ({{ s.email }}). It is shown only once: copy it now.</p>
          <div class="secret"><span>{{ s.password }}</span><button class="btn sm" (click)="copy(s.password)"><sw-icon name="copy" [size]="14" /> Copy</button></div>
          <div class="acts"><button class="btn primary" (click)="secret.set(null)">Done</button></div>
        </div>
      </div>
    }
  `,
  styles: [`
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
    .st { padding: 16px 18px; display: flex; flex-direction: column; gap: 6px; } .st b { font-size: 26px; }
    .filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
    .search { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 14px; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); min-width: 260px; }
    .search input { flex: 1; background: none; border: 0; outline: none; color: var(--sw-text); font: inherit; }
    .sel { height: 34px; border-radius: 12px; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); color: var(--sw-text); padding: 0 10px; font: inherit; font-size: 13px; }
    .sel option { background: var(--sw-solid); }
    .who { display: flex; gap: 10px; align-items: center; } .who span:last-child { display: flex; flex-direction: column; } .who small { font-size: 12px; }
    .who b { display: flex; gap: 6px; align-items: center; }
    .av { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-pill); color: var(--sw-pill-ink); font: 650 12.5px var(--sw-font-display); flex: none; }
    tr.off td { opacity: .6; }
    td .chip { margin-right: 4px; }
    .acts { white-space: nowrap; } .acts .btn { margin-left: 4px; }
    .small { font-size: 12.5px; margin-top: 8px; }
    .err { color: #ff98aa; font-size: 13px; }
    @media (max-width: 900px) { .stats { grid-template-columns: 1fr 1fr 1fr; } .table { display: block; overflow-x: auto; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly label = ROLE_LABEL;
  readonly help = ROLE_HELP;
  readonly roles: Role[] = ['STAFF', 'MANAGER', 'ADMIN', 'PARTICIPANT'];
  readonly allRoles: Role[] = ['STAFF', 'MANAGER', 'ADMIN', 'PARTICIPANT'];
  readonly list = signal<{ accounts: AccountView[]; participants: number; organizers: number } | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly q = signal('');
  readonly role = signal<Role | null>(null);
  readonly creating = signal(false);
  readonly formError = signal<string | null>(null);
  readonly secret = signal<{ name: string; email: string; password: string } | null>(null);
  readonly me = computed(() => this.auth.user()?.id ?? null);
  readonly disabledCount = computed(() => (this.list()?.accounts ?? []).filter((a) => a.disabled).length);
  form: { name: string; email: string; role: Role } = { name: '', email: '', role: 'STAFF' };
  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit() { this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.list.set(await firstValueFrom(this.api.accounts(this.q().trim() || undefined, this.role())));
    } catch (e) {
      this.error.set(errorMessage(e, 'Could not load accounts.'));
    } finally {
      this.loading.set(false);
    }
  }

  queue() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(), 300);
  }

  setRole(r: Role | null) { this.role.set(r); this.load(); }
  initials(name: string) { return name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }

  openNew() {
    this.form = { name: '', email: '', role: 'STAFF' };
    this.formError.set(null);
    this.creating.set(true);
  }

  async create() {
    this.busy.set(true);
    this.formError.set(null);
    try {
      const r = await firstValueFrom(this.api.createAccount({ name: this.form.name.trim(), email: this.form.email.trim(), role: this.form.role }));
      this.creating.set(false);
      this.secret.set({ name: r.account.name, email: r.account.email, password: r.temporaryPassword });
      this.load();
    } catch (e) {
      this.formError.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async changeRole(a: AccountView, role: Role) {
    if (role === a.role) return;
    await this.update(a, { role }, `${a.name} is now ${ROLE_LABEL[role]}`);
  }

  async toggle(a: AccountView) {
    if (!a.disabled && !confirm(`Disable ${a.name}? They are signed out everywhere and cannot sign in until you enable them again.`)) return;
    await this.update(a, { disabled: !a.disabled }, a.disabled ? `${a.name} can sign in again` : `${a.name} is disabled`);
  }

  async reset(a: AccountView) {
    if (!confirm(`Reset the password of ${a.name}? Their current password stops working and they are signed out.`)) return;
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.api.resetAccountPassword(a.id));
      this.secret.set({ name: r.account.name, email: r.account.email, password: r.temporaryPassword });
    } catch (e) {
      this.toast.error('Could not reset the password', errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async copy(text: string) {
    try { await navigator.clipboard.writeText(text); this.toast.success('Copied'); } catch { /* the password stays visible */ }
  }

  private async update(a: AccountView, body: { role?: Role; disabled?: boolean }, done: string) {
    this.busy.set(true);
    try {
      const saved = await firstValueFrom(this.api.updateAccount(a.id, body));
      this.list.update((l) => l && { ...l, accounts: l.accounts.map((x) => (x.id === saved.id ? saved : x)) });
      this.toast.success(done);
    } catch (e) {
      this.toast.error('Change not saved', errorMessage(e));
      this.load();
    } finally {
      this.busy.set(false);
    }
  }
}
