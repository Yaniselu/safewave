import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AlertPriority, AlertView, ApiService, IconComponent, TimeAgoPipe, ToastService, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

@Component({
  selector: 'sw-alerts',
  imports: [FormsModule, IconComponent, TimeAgoPipe],
  template: `
    <div class="page">
      <div class="page-title"><div><p class="eyebrow">Participant notifications</p><h1>Alerts</h1>
        <p>Messages appear instantly on every participant's phone, optionally limited to one zone.</p></div></div>

      <div class="layout">
        <form class="panel card composer" (ngSubmit)="publish()">
          <div class="card-head"><h2><sw-icon name="megaphone" [size]="16" /> New alert</h2>
            <button type="button" class="btn sm" (click)="draft()" [disabled]="!zoneId() || drafting()" [title]="zoneId() ? '' : 'Choose a zone first'">
              <sw-icon name="sparkles" [size]="14" /> {{ drafting() ? 'Drafting…' : 'Draft with AI' }}</button></div>
          @if (aiNote()) { <p class="ai-note"><sw-icon name="sparkles" [size]="13" /> {{ aiNote() }} Review and edit before publishing.</p> }
          <label class="field"><span>Zone</span>
            <select name="zone" [ngModel]="zoneId()" (ngModelChange)="zoneId.set($event)">
              <option value="">Whole festival</option>
              @for (z of store.zones(); track z.id) { <option [value]="z.id">{{ z.name }}</option> }
            </select></label>
          <label class="field"><span>Title</span>
            <input name="title" [ngModel]="title()" (ngModelChange)="title.set($event)" maxlength="80" required placeholder="e.g. Main Stage is very crowded" />
            <span class="hint">{{ title().length }}/80</span></label>
          <label class="field"><span>Message</span>
            <textarea name="message" rows="4" [ngModel]="message()" (ngModelChange)="message.set($event)" maxlength="400" required placeholder="What should people do? Keep it short and actionable."></textarea>
            <span class="hint">{{ message().length }}/400</span></label>
          <div class="two">
            <label class="field"><span>Priority</span>
              <div class="seg">
                @for (p of prios; track p) { <button type="button" [class.on]="priority() === p" (click)="priority.set(p)">{{ p.charAt(0) + p.slice(1).toLowerCase() }}</button> }
              </div></label>
            <label class="field"><span>Expires after</span>
              <select name="exp" [ngModel]="expires()" (ngModelChange)="expires.set(+$event)">
                @for (m of [15, 30, 60, 120, 240, 720]; track m) { <option [value]="m">{{ m < 60 ? m + ' min' : m / 60 + ' h' }}</option> }
              </select></label>
          </div>
          <div class="preview">
            <span class="lbl">Phone preview</span>
            <div class="toast" [class.warn]="priority() === 'WARNING'" [class.crit]="priority() === 'CRITICAL'">
              <sw-icon name="megaphone" [size]="16" /><div><b>{{ title() || 'Alert title' }}</b><p>{{ message() || 'Your message appears here.' }}</p></div>
            </div>
          </div>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="btn primary lg block" type="submit" [disabled]="!valid() || busy()">{{ busy() ? 'Publishing…' : 'Publish to participants' }}</button>
        </form>

        <section class="panel card">
          <div class="card-head"><h2><sw-icon name="history" [size]="16" /> History</h2><span class="sub">{{ activeCount() }} active</span></div>
          @for (a of alerts(); track a.id) {
            <div class="al" [class.inactive]="!a.active">
              <span class="pi" [class.warn]="a.priority === 'WARNING'" [class.crit]="a.priority === 'CRITICAL'"><sw-icon name="megaphone" [size]="14" /></span>
              <div class="grow">
                <b>{{ a.title }}</b>
                @if (a.source === 'AI_ASSISTED') { <span class="chip violet sm"><sw-icon name="sparkles" [size]="10" /> AI-drafted</span> }
                <p>{{ a.message }}</p>
                <small class="faint">{{ a.zoneName ?? 'Whole festival' }} · {{ a.publishedAt | ago }}@if (a.active && a.expiresAt) { · expires {{ a.expiresAt | ago }} }@if (!a.active) { · expired }</small>
              </div>
              @if (a.active) { <button class="btn ghost sm" (click)="expire(a)">End now</button> }
            </div>
          } @empty { <div class="empty"><p class="title">No alerts published yet</p></div> }
        </section>
      </div>
    </div>
  `,
  styles: [`
    .layout { display: grid; grid-template-columns: 480px minmax(0, 1fr); gap: 16px; align-items: start; }
    .composer { display: flex; flex-direction: column; gap: 14px; }
    .ai-note { font-size: 12.5px; color: #cdbdff; display: flex; gap: 6px; align-items: center; padding: 8px 10px; border-radius: 14px; background: rgba(167,139,250,.08); border: 1px solid rgba(167,139,250,.25); }
    .two { display: grid; grid-template-columns: auto 1fr; gap: 14px; }
    .lbl { display: block; font: 600 10.5px var(--sw-font-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--sw-text-3); margin-bottom: 6px; }
    .toast { display: flex; gap: 12px; padding: 13px; border-radius: 20px; background: rgba(214, 243, 60, .07); border: 1px solid rgba(214, 243, 60, .25); }
    .toast.warn { background: rgba(255,201,61,.08); border-color: rgba(255,201,61,.3); } .toast.crit { background: rgba(255,77,109,.1); border-color: rgba(255,77,109,.4); }
    .toast p { font-size: 13px; color: var(--sw-text-2); margin-top: 2px; white-space: pre-line; }
    .err { color: #ff98aa; font-size: 13px; }
    .al { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--sw-line); align-items: flex-start; }
    .al.inactive { opacity: .55; }
    .al p { font-size: 13px; color: var(--sw-text-2); margin: 3px 0; }
    .al small { font-size: 12px; }
    .grow { flex: 1; min-width: 0; } .grow b { margin-right: 6px; }
    .chip.sm { font-size: 10.5px; padding: 1px 7px; height: auto; display: inline-flex; gap: 3px; align-items: center; }
    .pi { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: rgba(214, 243, 60, .1); color: var(--sw-cyan); flex: none; }
    .pi.warn { background: rgba(255,201,61,.12); color: var(--sw-yellow); } .pi.crit { background: rgba(255,77,109,.14); color: var(--sw-red); }
    @media (max-width: 1100px) { .layout { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlertsPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly zone = input<string>();
  readonly draftParam = input<string>(undefined, { alias: 'draft' });
  readonly prios: AlertPriority[] = ['INFO', 'WARNING', 'CRITICAL'];
  readonly alerts = signal<AlertView[]>([]);
  readonly zoneId = signal('');
  readonly title = signal('');
  readonly message = signal('');
  readonly priority = signal<AlertPriority>('INFO');
  readonly expires = signal(60);
  readonly aiAssisted = signal(false);
  readonly aiNote = signal<string | null>(null);
  readonly drafting = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly valid = computed(() => this.title().trim().length >= 3 && this.message().trim().length >= 5);
  readonly activeCount = computed(() => this.alerts().filter((a) => a.active).length);

  constructor() {
    effect(() => {
      const z = this.zone(); const d = this.draftParam();
      if (z) untracked(() => { this.zoneId.set(z); if (d) setTimeout(() => this.draft()); });
    });
    effect(() => { this.store.alertsVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => this.load(fid)); });
  }

  async load(fid: string) { this.alerts.set(await firstValueFrom(this.api.alertHistory(fid)).catch(() => this.alerts())); }

  async draft() {
    const fid = this.store.festivalId(); const z = this.zoneId();
    if (!fid || !z) return;
    this.drafting.set(true);
    try {
      const g = await firstValueFrom(this.api.draftAlert(fid, z));
      this.title.set(g.result.title); this.message.set(g.result.message); this.priority.set(g.result.priority);
      this.aiAssisted.set(true);
      this.aiNote.set(`Drafted by ${g.provider?.startsWith('claude') ? 'Claude' : 'the rule engine'} from live zone data.`);
    } catch (e) { this.toast.error('AI draft unavailable', errorMessage(e)); }
    finally { this.drafting.set(false); }
  }

  async publish() {
    const fid = this.store.festivalId();
    if (!fid || !this.valid()) return;
    this.busy.set(true); this.error.set(null);
    try {
      await firstValueFrom(this.api.publishAlert(fid, {
        title: this.title().trim(), message: this.message().trim(), priority: this.priority(), zoneId: this.zoneId() || null,
        expiresInMinutes: this.expires(), aiAssisted: this.aiAssisted(),
      }));
      this.toast.success('Alert published', 'Participants were notified.');
      this.title.set(''); this.message.set(''); this.aiAssisted.set(false); this.aiNote.set(null); this.priority.set('INFO');
      this.load(fid);
    } catch (e) { this.error.set(errorMessage(e)); }
    finally { this.busy.set(false); }
  }

  async expire(a: AlertView) {
    try { await firstValueFrom(this.api.expireAlert(a.id)); this.toast.success('Alert ended'); const fid = this.store.festivalId(); if (fid) this.load(fid); }
    catch (e) { this.toast.error('Could not end the alert', errorMessage(e)); }
  }
}
