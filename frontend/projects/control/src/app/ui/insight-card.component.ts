import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, InsightView, TimeAgoPipe, ToastService, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

const KIND_LABEL: Record<InsightView['kind'], string> = { ATTENTION: 'Attention', DUPLICATE_CLUSTER: 'Duplicate cluster', CROWD_RISK: 'Crowd risk forecast' };

/** One AI insight with its reasoning and evidence. Acting on it is always a human step. */
@Component({
  selector: 'sw-insight-card',
  imports: [IconComponent, TimeAgoPipe, RouterLink],
  template: `
    @let i = insight();
    <article class="ins" [class]="'ins sev-' + i.severity" [class.done]="i.status !== 'OPEN'">
      <header>
        <span class="ai-label"><sw-icon name="sparkles" [size]="12" /> AI {{ kindLabel[i.kind] }}</span>
        <span class="prio" [class]="'prio ' + i.severity">{{ i.severity }}</span>
        <span class="faint t">{{ i.createdAt | ago }}</span>
      </header>
      <h3>{{ i.title }}</h3>
      <p class="sum">{{ i.summary }}</p>
      @if (i.recommendations.length) {
        <div class="recs">
          <span class="lbl">Suggested actions</span>
          <ul>@for (r of i.recommendations; track $index) { <li>{{ r }}</li> }</ul>
        </div>
      }
      @if (open()) {
        <dl class="ev">
          @for (e of evidence(); track e.k) { <dt>{{ e.k }}</dt><dd>{{ e.v }}</dd> }
        </dl>
        @if (basedOn().length) {
          <div class="based"><span class="lbl">Based on</span>@for (b of basedOn(); track $index) { <q>{{ b }}</q> }</div>
        }
      }
      <footer>
        <button class="btn ghost sm" (click)="open.set(!open())"><sw-icon [name]="open() ? 'chevron-up' : 'chevron-down'" [size]="14" /> {{ open() ? 'Hide' : 'Why?' }}</button>
        <span class="faint prov">{{ i.provider?.startsWith('claude') ? 'Claude' : 'Rule engine' }}</span>
        <span class="grow"></span>
        @if (i.status === 'OPEN') {
          @if (i.zoneId) { <a class="btn sm" [routerLink]="['/incidents']" [queryParams]="{ zone: i.zoneId }">View reports</a> }
          <button class="btn ghost sm" (click)="act('dismiss')" [disabled]="busy()">Dismiss</button>
          <button class="btn primary sm" (click)="act('acknowledge')" [disabled]="busy()"><sw-icon name="check" [size]="14" /> Acknowledge</button>
        } @else {
          <span class="chip">{{ i.status === 'ACKNOWLEDGED' ? 'Acknowledged' : 'Dismissed' }}</span>
        }
      </footer>
    </article>
  `,
  styles: [`
    .ins { border: 1px solid rgba(167,139,250,.25); border-radius: 18px; padding: 14px; background: linear-gradient(180deg, rgba(167,139,250,.07), rgba(167,139,250,.015)); }
    .ins.sev-HIGH, .ins.sev-CRITICAL { border-color: rgba(255,77,109,.4); background: linear-gradient(180deg, rgba(255,77,109,.09), rgba(167,139,250,.02)); }
    .ins.done { opacity: .62; }
    header { display: flex; align-items: center; gap: 10px; }
    .ai-label { display: inline-flex; align-items: center; gap: 5px; font: 600 10.5px/1 var(--sw-font-mono); letter-spacing: .08em; text-transform: uppercase; color: #cdbdff; }
    .t { margin-left: auto; font-size: 12px; }
    h3 { font-size: 15px; margin: 8px 0 4px; }
    .sum { font-size: 13.5px; color: var(--sw-text-2); line-height: 1.5; }
    .lbl { display: block; font: 600 10.5px var(--sw-font-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--sw-text-3); margin: 10px 0 4px; }
    ul { margin: 0; padding-left: 18px; font-size: 13.5px; display: flex; flex-direction: column; gap: 3px; }
    .ev { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 12.5px; margin: 12px 0 0; padding: 10px; border-radius: 14px; background: rgba(0,0,0,.2); }
    .ev dt { color: var(--sw-text-3); } .ev dd { margin: 0; font-family: var(--sw-font-mono); }
    .based q { display: block; font-size: 12.5px; color: var(--sw-text-2); padding: 4px 0 4px 10px; border-left: 2px solid rgba(167,139,250,.4); margin-bottom: 4px; quotes: none; }
    footer { display: flex; align-items: center; gap: 6px; margin-top: 12px; flex-wrap: wrap; }
    .grow { flex: 1; } .prov { font-size: 12px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InsightCardComponent {
  private readonly api = inject(ApiService);
  private readonly store = inject(OpsStore);
  private readonly toast = inject(ToastService);
  readonly insight = input.required<InsightView>();
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly kindLabel = KIND_LABEL;

  private readonly ev = computed(() => {
    const e = this.insight().evidence as unknown;
    if (typeof e === 'string') { try { return JSON.parse(e) as Record<string, unknown>; } catch { return {}; } }
    return (e ?? {}) as Record<string, unknown>;
  });
  readonly basedOn = computed(() => (Array.isArray(this.ev()['basedOn']) ? (this.ev()['basedOn'] as string[]) : []));
  readonly evidence = computed(() => Object.entries(this.ev())
    .filter(([k, v]) => k !== 'basedOn' && (typeof v !== 'object' || v === null))
    .map(([k, v]) => ({ k: k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), v: String(v) })));

  async act(kind: 'acknowledge' | 'dismiss') {
    this.busy.set(true);
    try {
      const v = await firstValueFrom(kind === 'acknowledge' ? this.api.acknowledgeInsight(this.insight().id) : this.api.dismissInsight(this.insight().id));
      this.store.insights.update((l) => l.map((x) => (x.id === v.id ? v : x)));
      this.store.refreshOverviewSoon();
    } catch (e) { this.toast.error('Could not update the insight', errorMessage(e)); }
    finally { this.busy.set(false); }
  }
}
