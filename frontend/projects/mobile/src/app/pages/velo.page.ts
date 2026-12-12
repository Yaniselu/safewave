import { ChangeDetectionStrategy, Component, ElementRef, Injectable, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, IconComponent, VeloAction, VeloMessage, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';
import { LocationService } from '../core/location.service';

interface Bubble extends VeloMessage { actions?: VeloAction[]; emergency?: boolean; error?: boolean; }

/** Keeps the conversation while you switch tabs (in memory only, never stored on the device). */
@Injectable({ providedIn: 'root' })
export class VeloChat {
  readonly messages = signal<Bubble[]>([]);
  readonly engine = signal<string | null>(null);
  clear() { this.messages.set([]); }
}

const SCREEN_ROUTE: Record<string, string> = { REPORT: '/report', HELP: '/help', EMERGENCY: '/emergency', LOST_FOUND: '/lost-found', TICKET: '/ticket' };

@Component({
  selector: 'sw-velo',
  imports: [IonContent, IconComponent],
  template: `
    <ion-content [fullscreen]="true" #content>
      <div class="page-pad wrap">
        <header class="top">
          <div class="brand">
            <span class="logo"><sw-icon name="sparkles" [size]="20" /></span>
            <div><h1>Velo AI</h1><small class="faint">{{ engineLabel() }}</small></div>
          </div>
          @if (chat.messages().length) {
            <button class="rb" (click)="chat.clear()" aria-label="New conversation"><sw-icon name="refresh-cw" [size]="17" /></button>
          }
        </header>

        @if (!chat.messages().length) {
          <section class="hello rise">
            <h2>Hi{{ name() ? ' ' + name() : '' }}! Where do you want to go?</h2>
            <p class="muted">Ask me about stages, food, toilets or where it's less crowded. I can draw the shortest walking route on the map.</p>
            <div class="sugs">
              @for (s of suggestions; track s) { <button class="sug panel" (click)="send(s)">{{ s }}</button> }
            </div>
          </section>
        }

        <div class="thread" aria-live="polite">
          @for (m of chat.messages(); track $index) {
            <div class="msg" [class.me]="m.role === 'user'" [class.err]="m.error" [class.sos]="m.emergency">
              @if (m.role === 'velo') { <span class="av"><sw-icon name="sparkles" [size]="14" /></span> }
              <div class="bub">
                <p>{{ m.text }}</p>
                @if (m.actions?.length) {
                  <div class="acts">
                    @for (a of m.actions; track $index) {
                      @if (a.type === 'CALL') {
                        <a class="act call" href="tel:112"><sw-icon name="phone-call" [size]="15" /> {{ a.label }}</a>
                      } @else {
                        <button class="act" [class.primary]="a.type === 'NAVIGATE'" (click)="run(a)">
                          <sw-icon [name]="a.type === 'NAVIGATE' ? 'navigation' : a.screen === 'EMERGENCY' ? 'siren' : 'arrow-up-right'" [size]="15" />
                          {{ a.type === 'NAVIGATE' ? 'Route to ' + a.label : a.label }}
                        </button>
                      }
                    }
                  </div>
                }
              </div>
            </div>
          }
          @if (sending()) {
            <div class="msg"><span class="av"><sw-icon name="sparkles" [size]="14" /></span><div class="bub typing"><i></i><i></i><i></i></div></div>
          }
        </div>
        <p class="note faint">Velo AI can make mistakes. It is not an emergency service: in danger, call <a href="tel:112">112</a>.
          Your messages are sent to the SAFEWAVE server to answer you and are not stored.</p>
      </div>
    </ion-content>

    <form class="composer glass" (submit)="$event.preventDefault(); send(draft())">
      <input #box type="text" [value]="draft()" (input)="draft.set($any($event.target).value)" maxlength="500"
             placeholder="Ask Velo AI…" aria-label="Message Velo AI" enterkeyhint="send" autocomplete="off" />
      <button type="submit" class="send" [disabled]="!draft().trim() || sending()" aria-label="Send"><sw-icon name="send" [size]="18" /></button>
    </form>
  `,
  styles: [`
    :host { display: block; height: 100%; position: relative; }
    .wrap { padding-bottom: 190px; }
    .top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
    .brand { display: flex; align-items: center; gap: 12px; h1 { font-size: 22px; } small { font-size: 12px; } }
    .logo { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-lime); color: var(--sw-accent-ink);
      box-shadow: 0 0 0 6px rgba(214, 243, 60, .14); }
    .rb { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface-2); border: 1px solid var(--sw-line); color: var(--sw-text); cursor: pointer; }
    .hello { margin: 14px 0 18px; h2 { font-size: 26px; line-height: 1.15; margin-bottom: 8px; } p { font-size: 14px; } }
    .sugs { display: grid; gap: 8px; margin-top: 18px; }
    .sug { text-align: left; padding: 14px 16px; border-radius: 20px; font-size: 14px; color: var(--sw-text); cursor: pointer; }
    .thread { display: flex; flex-direction: column; gap: 12px; }
    .msg { display: flex; gap: 8px; align-items: flex-end; max-width: 92%; }
    .msg.me { align-self: flex-end; flex-direction: row-reverse; }
    .av { width: 28px; height: 28px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface-2); border: 1px solid var(--sw-line); color: var(--sw-lime); }
    .bub { padding: 11px 14px; border-radius: 20px 20px 20px 6px; background: rgba(32, 33, 36, .82); border: 1px solid var(--sw-line); font-size: 14.5px; line-height: 1.45;
      p { margin: 0; white-space: pre-wrap; } }
    .me .bub { background: var(--sw-lime); color: var(--sw-accent-ink); border-color: transparent; border-radius: 20px 20px 6px 20px; }
    .err .bub { border-color: rgba(255, 93, 115, .4); color: #ffb3c1; }
    .sos .bub { border-color: rgba(255, 93, 115, .55); background: rgba(80, 16, 28, .6); }
    .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .act { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 999px; font-size: 13px; font-weight: 600; cursor: pointer;
      background: var(--sw-surface-2); border: 1px solid var(--sw-line-strong); color: var(--sw-text); text-decoration: none; }
    .act.primary { background: var(--sw-lime); color: var(--sw-accent-ink); border-color: transparent; }
    .act.call { background: var(--sw-red); color: #fff; border-color: transparent; }
    .typing { display: flex; gap: 4px; padding: 14px 16px; i { width: 7px; height: 7px; border-radius: 50%; background: var(--sw-text-2); animation: blink 1.2s infinite; }
      i:nth-child(2) { animation-delay: .2s; } i:nth-child(3) { animation-delay: .4s; } }
    @keyframes blink { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
    .note { font-size: 11.5px; margin-top: 20px; text-align: center; line-height: 1.5; a { color: var(--sw-text); font-weight: 700; } }
    .composer { position: absolute; z-index: 15; left: 14px; right: 14px; bottom: calc(env(safe-area-inset-bottom, 0px) + 98px); height: 56px; border-radius: 999px;
      display: flex; align-items: center; gap: 8px; padding: 0 6px 0 18px; background: rgba(28, 29, 31, .82); }
    .composer input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--sw-text); font: 500 15px/1 var(--sw-font); }
    .send { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-lime); color: var(--sw-accent-ink); border: 0; cursor: pointer; }
    .send:disabled { opacity: .45; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VeloPage implements OnInit {
  readonly chat = inject(VeloChat);
  private readonly api = inject(ApiService);
  private readonly store = inject(FestivalStore);
  private readonly location = inject(LocationService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly content = viewChild<IonContent>('content');
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  readonly draft = signal('');
  readonly sending = signal(false);
  private readonly auth = inject(AuthService);
  readonly name = computed(() => (this.auth.user()?.displayName ?? '').split(' ')[0]);
  readonly suggestions = [
    'Take me to the Food Corner',
    'Where is it less crowded right now?',
    'Unde e cea mai apropiată toaletă?',
    'I lost my wallet, what do I do?',
  ];
  readonly engineLabel = computed(() => {
    const e = this.chat.engine();
    return !e ? 'Your festival assistant' : e.startsWith('gemini') ? 'Powered by Google Gemini · live festival data' : 'Offline answers · live festival data';
  });

  constructor() {
    effect(() => { this.chat.messages().length; this.sending(); setTimeout(() => this.content()?.scrollToBottom(250), 30); });
  }

  ngOnInit() {
    this.store.ensureLoaded();
    if (!this.chat.engine()) firstValueFrom(this.api.veloStatus()).then((s) => this.chat.engine.set(s.engine)).catch(() => undefined);
    // Home can open the chat with a question: /velo?q=…
    const q = this.route.snapshot.queryParamMap.get('q');
    if (q) { this.router.navigate([], { queryParams: {}, replaceUrl: true }); this.send(q); }
  }

  async send(text: string) {
    const t = text.trim().slice(0, 500);
    const f = this.store.festival();
    if (!t || this.sending()) return;
    this.draft.set('');
    this.chat.messages.update((m) => [...m, { role: 'user', text: t }]);
    if (!f) { this.fail('The festival is still loading. Try again in a moment.'); return; }
    this.sending.set(true);
    try {
      const pos = this.location.position();
      const history = this.chat.messages().filter((m) => !m.error).slice(-12).map(({ role, text }) => ({ role, text }));
      const res = await firstValueFrom(this.api.veloChat(f.id, { messages: history, lat: pos?.lat ?? null, lng: pos?.lng ?? null }));
      this.chat.engine.set(res.engine);
      this.chat.messages.update((m) => [...m, { role: 'velo', text: res.reply, actions: res.actions, emergency: res.emergency }]);
    } catch (e) {
      this.fail(errorMessage(e, 'Velo AI is not reachable right now. Check your connection and try again.'));
    } finally {
      this.sending.set(false);
    }
  }

  run(a: VeloAction) {
    if (a.type === 'NAVIGATE' && a.targetId) this.router.navigate(['/map'], { queryParams: { to: a.targetId } });
    else if (a.type === 'OPEN' && a.screen && SCREEN_ROUTE[a.screen]) this.router.navigateByUrl(SCREEN_ROUTE[a.screen]);
  }

  private fail(text: string) {
    this.chat.messages.update((m) => [...m, { role: 'velo', text, error: true }]);
  }
}
