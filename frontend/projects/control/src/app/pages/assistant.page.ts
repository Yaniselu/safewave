import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, AssistantAnswer, Generated, IconComponent, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

interface Turn { q: string; a: Generated<AssistantAnswer> | null; error: string | null; }

const EXAMPLES = [
  'Which zone needs attention right now?',
  'What are the most common problems in the last hour?',
  'Where should I send available staff?',
  'Summarize open help requests',
];

@Component({
  selector: 'sw-assistant',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page narrow">
      <div class="page-title"><div><p class="eyebrow">Ask about the festival in plain language</p><h1>AI assistant</h1>
        <p>Answers use live reports, help requests, staff status and the simulated crowd feed. It cannot take actions — you do.</p></div></div>

      <div class="convo" #convo>
        @for (t of turns(); track $index) {
          <div class="q"><span>{{ t.q }}</span></div>
          @if (t.a; as a) {
            <div class="a ai-box">
              <span class="ai-label"><sw-icon name="sparkles" [size]="12" /> {{ a.provider?.startsWith('claude') ? 'Claude' : 'Rule engine' }}{{ a.fallback ? ' · fallback' : '' }}</span>
              <p class="ans">{{ a.result.answer }}</p>
              @if (a.result.suggestedActions.length) {
                <span class="lbl">Suggested actions (for you to decide)</span>
                <ul>@for (s of a.result.suggestedActions; track $index) { <li>{{ s }}</li> }</ul>
              }
              @if (a.result.basedOn.length) {
                <details><summary>Based on {{ a.result.basedOn.length }} data point{{ a.result.basedOn.length > 1 ? 's' : '' }}</summary>
                  <ul class="based">@for (b of a.result.basedOn; track $index) { <li>{{ b }}</li> }</ul></details>
              }
            </div>
          } @else if (t.error) {
            <div class="a err">{{ t.error }}</div>
          } @else {
            <div class="a ai-box thinking"><span class="dots"><i></i><i></i><i></i></span> Looking at live data…</div>
          }
        } @empty {
          <div class="intro panel">
            <sw-icon name="sparkles" [size]="26" />
            <p>Try one of these:</p>
            <div class="ex">@for (e of examples; track e) { <button class="chip" (click)="ask(e)">{{ e }}</button> }</div>
          </div>
        }
      </div>

      <form class="composer panel glass" (ngSubmit)="ask(question())">
        <input class="input" name="q" [ngModel]="question()" (ngModelChange)="question.set($event)" maxlength="300" placeholder="Ask a question about the festival…" autocomplete="off" aria-label="Question" />
        <button class="btn primary" type="submit" [disabled]="!question().trim() || busy()"><sw-icon name="send" [size]="15" /> Ask</button>
      </form>
    </div>
  `,
  styles: [`
    .page.narrow { max-width: 860px; }
    .convo { display: flex; flex-direction: column; gap: 12px; min-height: 300px; padding-bottom: 100px; }
    .q { display: flex; justify-content: flex-end; } .q span { background: var(--sw-surface-3); border: 1px solid var(--sw-line-strong); padding: 10px 14px; border-radius: 18px 14px 4px 14px; max-width: 75%; font-size: 14px; }
    .a { max-width: 88%; } .ans { font-size: 14.5px; line-height: 1.55; margin-top: 8px; white-space: pre-line; }
    .lbl { display: block; font: 600 10.5px var(--sw-font-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--sw-text-3); margin: 12px 0 4px; }
    ul { margin: 0; padding-left: 18px; font-size: 13.5px; display: flex; flex-direction: column; gap: 3px; }
    details { margin-top: 10px; font-size: 12.5px; color: var(--sw-text-2); } summary { cursor: pointer; color: var(--sw-text-3); }
    .based { margin-top: 6px; font-size: 12.5px; color: var(--sw-text-2); }
    .err { color: #ff98aa; font-size: 13.5px; padding: 10px 14px; border: 1px solid rgba(255,77,109,.3); border-radius: 16px; }
    .thinking { display: flex; gap: 10px; align-items: center; font-size: 13px; color: var(--sw-text-2); }
    .dots { display: inline-flex; gap: 4px; } .dots i { width: 6px; height: 6px; border-radius: 50%; background: #cdbdff; animation: b 1s infinite; } .dots i:nth-child(2) { animation-delay: .15s; } .dots i:nth-child(3) { animation-delay: .3s; }
    @keyframes b { 0%, 100% { opacity: .3; transform: none; } 50% { opacity: 1; transform: translateY(-3px); } }
    .intro { padding: 28px; display: flex; flex-direction: column; align-items: center; gap: 12px; color: #cdbdff; text-align: center; }
    .intro p { color: var(--sw-text-2); }
    .ex { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
    .ex .chip { cursor: pointer; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); color: var(--sw-text); font: inherit; font-size: 13px; padding: 6px 12px; height: auto; }
    .ex .chip:hover { border-color: rgba(167,139,250,.5); }
    .composer { position: sticky; bottom: 20px; display: flex; gap: 8px; padding: 8px; border-radius: 20px; }
    .composer input { flex: 1; height: 42px; border: 0; background: transparent; font-size: 14.5px; } .composer input:focus { box-shadow: none; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantPage {
  private readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly convo = viewChild<ElementRef<HTMLElement>>('convo');
  readonly examples = EXAMPLES;
  readonly turns = signal<Turn[]>([]);
  readonly question = signal('');
  readonly busy = signal(false);

  async ask(q: string) {
    const fid = this.store.festivalId();
    q = q.trim();
    if (!fid || !q || this.busy()) return;
    this.busy.set(true);
    this.question.set('');
    const idx = this.turns().length;
    this.turns.update((l) => [...l, { q, a: null, error: null }]);
    this.scroll();
    try {
      const a = await firstValueFrom(this.api.ask(fid, q));
      this.turns.update((l) => l.map((t, i) => (i === idx ? { ...t, a } : t)));
    } catch (e) {
      this.turns.update((l) => l.map((t, i) => (i === idx ? { ...t, error: errorMessage(e) } : t)));
    } finally {
      this.busy.set(false);
      this.scroll();
    }
  }

  private scroll() { setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 30); }
}
