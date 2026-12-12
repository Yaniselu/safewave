import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  ApiService, AuthService, CATEGORY_LABEL, IconComponent, OpsReport, OpsReportDetail, Priority, ReportCategory, ReportStatus,
  STATUS_LABEL, TeamView, TimeAgoPipe, ToastService, errorMessage,
  SecureSrcDirective } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

const PRIORITIES: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

@Component({
  selector: 'sw-incidents',
  imports: [FormsModule, RouterLink, IconComponent, SecureSrcDirective, TimeAgoPipe],
  templateUrl: './incidents.page.html',
  styleUrl: './incidents.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncidentsPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  /** Route param and query param (component input binding). */
  readonly id = input<string>();
  readonly zone = input<string>();
  /** `?search=` from the top-bar search box. */
  readonly search = input<string>();

  readonly status = signal<ReportStatus | 'ACTIVE' | 'ALL'>('ACTIVE');
  readonly category = signal<ReportCategory | ''>('');
  readonly zoneId = signal<string>('');
  readonly minPriority = signal<Priority | ''>('');
  readonly q = signal('');
  readonly list = signal<OpsReport[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly detail = signal<OpsReportDetail | null>(null);
  readonly detailLoading = signal(false);
  readonly teams = signal<TeamView[]>([]);
  readonly assignTo = signal('');
  readonly note = signal('');
  readonly update = signal('');
  readonly busy = signal<string | null>(null);

  readonly categories = Object.entries(CATEGORY_LABEL) as [ReportCategory, string][];
  readonly statusLabel = STATUS_LABEL;
  readonly categoryLabel = CATEGORY_LABEL;
  readonly priorities = PRIORITIES;
  readonly statuses: ReportStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED'];
  readonly canTriage = computed(() => this.auth.hasRole('STAFF', 'MANAGER', 'ADMIN'));

  readonly visible = computed(() => {
    const s = this.status();
    let l = this.list();
    if (s === 'ACTIVE') l = l.filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS');
    const rank = (p: Priority) => PRIORITIES.indexOf(p);
    return [...l].sort((a, b) => (s === 'ACTIVE' ? rank(b.effectivePriority) - rank(a.effectivePriority) : 0) || b.createdAt.localeCompare(a.createdAt));
  });
  readonly members = computed(() => this.teams().flatMap((t) => t.members.map((m) => ({ ...m, team: t.name }))).sort((a, b) =>
    (a.status === 'AVAILABLE' ? 0 : a.status === 'BUSY' ? 1 : 2) - (b.status === 'AVAILABLE' ? 0 : b.status === 'BUSY' ? 1 : 2)));
  readonly report = computed(() => this.detail()?.report ?? null);
  readonly aiDiffers = computed(() => { const r = this.report(); return !!r?.ai.category && r.ai.category !== r.category; });

  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => { const z = this.zone(); if (z) untracked(() => this.zoneId.set(z)); });
    effect(() => {
      const term = this.search();
      if (term == null) return;
      untracked(() => {
        this.q.set(term);
        if (this.status() !== 'ALL') this.status.set('ALL');
        else { const fid = this.store.festivalId(); if (fid) this.load(fid); }
      });
    });
    effect(() => {
      this.store.reportsVersion(); this.status(); this.category(); this.zoneId(); this.minPriority();
      const fid = this.store.festivalId();
      if (fid) untracked(() => this.load(fid));
    });
    effect(() => {
      const id = this.id();
      this.store.reportsVersion();
      untracked(() => (id ? this.loadDetail(id, this.detail()?.report.id === id) : this.detail.set(null)));
    });
    effect(() => { this.store.teamVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => firstValueFrom(this.api.teams(fid)).then((t) => this.teams.set(t)).catch(() => undefined)); });
  }

  onSearch(v: string) {
    this.q.set(v);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { const fid = this.store.festivalId(); if (fid) this.load(fid); }, 300);
  }

  async load(fid: string) {
    this.error.set(null);
    const s = this.status();
    try {
      this.list.set(await firstValueFrom(this.api.opsReports(fid, {
        status: s === 'ACTIVE' || s === 'ALL' ? null : s, category: this.category(), zoneId: this.zoneId(),
        minPriority: this.minPriority(), q: this.q().trim() || null, hours: s === 'ACTIVE' ? null : 48,
      })));
    } catch (e) { this.error.set(errorMessage(e)); }
    finally { this.loading.set(false); }
  }

  async loadDetail(id: string, silent = false) {
    if (!silent) { this.detailLoading.set(true); this.detail.set(null); }
    try { this.detail.set(await firstValueFrom(this.api.opsReport(id))); }
    catch (e) { if (!silent) this.toast.error('Could not open the report', errorMessage(e)); }
    finally { this.detailLoading.set(false); }
  }

  open(r: OpsReport) { this.router.navigate(['/incidents', r.id], { queryParamsHandling: 'preserve' }); }
  close() { this.router.navigate(['/incidents'], { queryParamsHandling: 'preserve' }); }

  private async run(key: string, fn: () => Promise<unknown>, ok?: string) {
    this.busy.set(key);
    try {
      await fn();
      if (ok) this.toast.success(ok);
      const id = this.id(); if (id) await this.loadDetail(id, true);
      const fid = this.store.festivalId(); if (fid) this.load(fid);
    } catch (e) { this.toast.error('Action failed', errorMessage(e)); }
    finally { this.busy.set(null); }
  }

  setStatus(s: ReportStatus) { const r = this.report(); if (r) this.run('status', () => firstValueFrom(this.api.updateReport(r.id, { status: s })), `Marked ${STATUS_LABEL[s].toLowerCase()}`); }
  setPriority(p: Priority) { const r = this.report(); if (r) this.run('priority', () => firstValueFrom(this.api.updateReport(r.id, { priority: p })), 'Priority updated'); }
  acceptAi() { const r = this.report(); if (r?.ai.priority) this.setPriority(r.ai.priority); }
  assign() {
    const r = this.report(); const m = this.assignTo();
    if (r && m) this.run('assign', async () => { await firstValueFrom(this.api.assignReport(r.id, m)); this.assignTo.set(''); }, 'Staff assigned — they were notified');
  }
  addNote() {
    const r = this.report(); const t = this.note().trim();
    if (r && t) this.run('note', async () => { await firstValueFrom(this.api.addNote(r.id, t)); this.note.set(''); }, 'Internal note added');
  }
  publish() {
    const r = this.report(); const t = this.update().trim();
    if (r && t) this.run('update', async () => { await firstValueFrom(this.api.publicUpdate(r.id, t)); this.update.set(''); }, 'Update sent to the reporter');
  }
  quickUpdate(text: string) { this.update.set(text); }

  eventIcon(kind: string) {
    return ({ CREATED: 'plus', AI_ANALYZED: 'sparkles', ASSIGNED: 'user-plus', STATUS_CHANGED: 'refresh-cw', PRIORITY_CHANGED: 'gauge', NOTE: 'message-square', PUBLIC_UPDATE: 'send', DUPLICATE: 'layers' } as Record<string, string>)[kind] ?? 'history';
  }
}
