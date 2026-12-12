import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuditView, IconComponent, TimeAgoPipe, errorMessage } from '@sw/shared';
import { FESTIVAL_TZ } from '../core/festival-time';

/** What each audit action prefix covers, for the filter chips. */
const GROUPS = [
  { key: '', label: 'Everything' },
  { key: 'login', label: 'Sign-ins' },
  { key: 'admin', label: 'Accounts' },
  { key: 'safety', label: 'Safety' },
  { key: 'lineup', label: 'Line-up' },
  { key: 'festival', label: 'Banner' },
  { key: 'alert', label: 'Alerts' },
  { key: 'report', label: 'Incidents' },
  { key: 'help', label: 'Help' },
  { key: 'team', label: 'Team' },
  { key: 'ticket', label: 'Tickets' },
  { key: 'squad', label: 'Squad' },
];

/** Read-only trail of who did what, when (admins only). */
@Component({
  selector: 'sw-audit',
  imports: [IconComponent, TimeAgoPipe],
  template: `
    <div class="page">
      <div class="page-title">
        <div><p class="eyebrow">Administration</p><h1>Audit log</h1>
          <p>Every sensitive action, with who did it and when. Entries cannot be edited or deleted from the app.</p></div>
        <div class="actions">
          <button class="btn" (click)="load()" [disabled]="loading()"><sw-icon name="refresh-cw" [size]="15" /> Refresh</button>
          <button class="btn" (click)="exportCsv()" [disabled]="!rows().length"><sw-icon name="file-text" [size]="15" /> Export CSV</button>
        </div>
      </div>

      <section class="panel card">
        <div class="chips" role="group" aria-label="Filter">
          @for (g of groups; track g.key) { <button class="fc" [class.on]="group() === g.key" (click)="setGroup(g.key)">{{ g.label }}</button> }
        </div>
        @if (loading() && !rows().length) {
          <div class="skeleton" style="height: 300px"></div>
        } @else if (error()) {
          <div class="empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
        } @else {
          <table class="table">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr>
                  <td class="when"><b>{{ stamp(r.at) }}</b><small class="faint">{{ r.at | ago }}</small></td>
                  <td>{{ r.actor }}</td>
                  <td><span class="chip" [class.red]="danger(r.action)" [class.yellow]="warn(r.action)">{{ r.action }}</span></td>
                  <td class="det">{{ r.detail ?? '' }}@if (r.entityType) { <small class="faint"> · {{ r.entityType }}</small> }</td>
                </tr>
              } @empty {
                <tr><td colspan="4"><div class="empty"><p class="title">Nothing logged for this filter yet</p></div></td></tr>
              }
            </tbody>
          </table>
          <p class="faint small">Latest {{ rows().length }} entries. Times in festival time (Bucharest).</p>
        }
      </section>
    </div>
  `,
  styles: [`
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
    .fc { height: 32px; padding: 0 13px; border-radius: 99px; border: 1px solid var(--sw-line); background: var(--sw-surface); color: var(--sw-text-2); font: 540 13px var(--sw-font); cursor: pointer; }
    .fc.on { background: var(--sw-pill); color: var(--sw-pill-ink); border-color: transparent; }
    .when { white-space: nowrap; } .when b { display: block; font-size: 13px; } .when small { font-size: 11.5px; }
    .det { color: var(--sw-text-2); max-width: 520px; }
    .small { font-size: 12.5px; margin-top: 8px; }
    @media (max-width: 900px) { .table { display: block; overflow-x: auto; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditPage implements OnInit {
  private readonly api = inject(ApiService);
  readonly groups = GROUPS;
  readonly rows = signal<AuditView[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly group = signal('');
  readonly count = computed(() => this.rows().length);

  ngOnInit() { this.load(); }

  setGroup(g: string) { this.group.set(g); this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.rows.set(await firstValueFrom(this.api.audit(300, this.group() || undefined)));
    } catch (e) {
      this.error.set(errorMessage(e, 'Could not load the audit log.'));
    } finally {
      this.loading.set(false);
    }
  }

  stamp(iso: string) {
    return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: FESTIVAL_TZ });
  }
  danger(a: string) { return /evacuation_start|disable|delete|login_failed|reset/i.test(a); }
  warn(a: string) { return /close|cancel|delay|change_role|password/i.test(a); }

  exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['time', 'actor', 'action', 'entity_type', 'entity_id', 'detail'].join(',')]
      .concat(this.rows().map((r) => [r.at, r.actor, r.action, r.entityType, r.entityId, r.detail].map(esc).join(',')));
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `safewave-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
