import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, IconComponent, OpsScope } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

interface Step { text: string; at?: number }
interface Chapter { id: string; title: string; summary: string; audience: string; steps: Step[]; video?: string; poster?: string; duration?: number }

/** Chapters about pages this person cannot open are still listed, marked as "not in your view". */
const NEED: Record<string, (s: OpsScope) => boolean> = {
  'lost-found': (s) => s.lostFound,
  analytics: (s) => s.full,
  review: (s) => s.full,
};

/**
 * A short course on using Control: one chapter per job, each with a video recorded from the real
 * app (e2e/tutorial-videos.mjs) and the same steps as text. Progress is kept on this device.
 */
@Component({
  selector: 'sw-tutorial',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page tutorial">
      <div class="page-title">
        <div>
          <p class="eyebrow">Learn SAFEWAVE Control</p>
          <h1>Tutorial</h1>
          <p>A short course in logical order, from signing in to the end-of-festival review. Every chapter has a video recorded in this app and the same steps written out.</p>
        </div>
        @if (chapters().length) {
          <div class="course-progress" [attr.aria-label]="doneCount() + ' of ' + chapters().length + ' chapters done'">
            <div class="ring" [style.--p]="pct()"><b>{{ pct() }}%</b></div>
            <div><b>{{ doneCount() }} of {{ chapters().length }} chapters</b><small>{{ totalMin() }} min in total</small></div>
          </div>
        }
      </div>

      @if (error()) {
        <div class="panel empty"><sw-icon name="circle-alert" [size]="26" /><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
      } @else if (loading()) {
        <div class="layout"><div class="panel skeleton" style="height: 520px"></div><div class="panel skeleton" style="height: 520px"></div></div>
      } @else if (!chapters().length) {
        <div class="panel empty"><sw-icon name="graduation-cap" [size]="28" /><p class="title">No chapters yet</p><p class="faint">The tutorial videos have not been added to this build.</p></div>
      } @else {
        <div class="layout">
          <nav class="panel outline" aria-label="Chapters">
            <ol>
              @for (c of chapters(); track c.id; let i = $index) {
                <li>
                  <button [class.on]="c.id === current()?.id" [class.done]="done().has(c.id)" (click)="open(c.id)" [attr.aria-current]="c.id === current()?.id ? 'step' : null">
                    <span class="num">@if (done().has(c.id)) { <sw-icon name="check" [size]="14" /> } @else { {{ i + 1 }} }</span>
                    <span class="txt"><b>{{ c.title }}</b>
                      <small>{{ c.duration ? fmt(c.duration) : '—' }} · {{ c.steps.length }} steps @if (!allowed(c)) { · <em>not in your view</em> }</small></span>
                  </button>
                </li>
              }
            </ol>
          </nav>

          @if (current(); as c) {
            <section class="lesson">
              <div class="player panel">
                @if (c.video && !videoError()) {
                  <video #video [src]="'tutorial/' + c.video" [poster]="c.poster ? 'tutorial/' + c.poster : ''" controls playsinline preload="metadata"
                         (timeupdate)="time.set(video.currentTime)" (ended)="markDone(c.id)" (error)="videoError.set(true)"
                         [attr.aria-label]="'Video: ' + c.title"></video>
                } @else {
                  <div class="novideo"><sw-icon name="circle-alert" [size]="24" /><p>{{ c.video ? 'The video could not be loaded.' : 'This chapter has no video yet.' }} The steps below explain the same thing.</p></div>
                }
              </div>

              <div class="panel info">
                <div class="head">
                  <div>
                    <p class="eyebrow">Chapter {{ index() + 1 }} of {{ chapters().length }}</p>
                    <h2>{{ c.title }}</h2>
                    <p class="faint">{{ c.summary }}</p>
                  </div>
                  <span class="chip sm" [class.violet]="c.audience !== 'all'">{{ c.audience === 'all' ? 'Everyone' : c.audience }}</span>
                </div>
                @if (!allowed(c)) {
                  <p class="note"><sw-icon name="lock" [size]="13" /> Your role does not open this page, so it is not in your menu. Watch it to know what your managers can do.</p>
                }
                <ol class="steps">
                  @for (s of c.steps; track $index; let i = $index) {
                    <li [class.now]="i === activeStep()">
                      <button (click)="seek(s)" [disabled]="s.at == null || videoError()" [attr.aria-label]="'Play step ' + (i + 1)">
                        <span class="n">{{ i + 1 }}</span>
                        <span class="t">{{ s.text }}</span>
                        @if (s.at != null) { <time>{{ fmt(s.at) }}</time> }
                      </button>
                    </li>
                  }
                </ol>
                <div class="nav">
                  <button class="btn" (click)="go(-1)" [disabled]="index() === 0"><sw-icon name="chevron-left" [size]="15" /> Previous</button>
                  @if (!done().has(c.id)) {
                    <button class="btn primary" (click)="markDone(c.id); go(1)"><sw-icon name="check" [size]="15" /> {{ index() < chapters().length - 1 ? 'Done, next chapter' : 'Finish the course' }}</button>
                  } @else {
                    <button class="btn" (click)="go(1)" [disabled]="index() === chapters().length - 1">Next <sw-icon name="chevron-right" [size]="15" /></button>
                  }
                </div>
              </div>
            </section>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .course-progress { display: flex; align-items: center; gap: 12px; padding: 10px 16px 10px 10px; border-radius: 999px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .course-progress small { display: block; color: var(--sw-text-3); font-size: 12px; }
    .ring { --p: 0; width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; font-size: 11px;
      background: radial-gradient(closest-side, var(--sw-bg-2, #15171c) 78%, transparent 80% 100%), conic-gradient(var(--sw-lime) calc(var(--p) * 1%), var(--sw-surface-2) 0); }
    .layout { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 16px; align-items: start; }
    .outline { padding: 10px; position: sticky; top: 12px; max-height: calc(100vh - 24px); overflow-y: auto; }
    .outline ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .outline button { width: 100%; display: flex; gap: 12px; align-items: center; text-align: left; padding: 10px; border-radius: 14px; background: none; border: 1px solid transparent; color: var(--sw-text); cursor: pointer; }
    .outline button:hover { background: var(--sw-surface-2); }
    .outline button.on { background: var(--sw-surface-2); border-color: var(--sw-line); }
    .outline .num { flex: none; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font: 600 12px/1 var(--sw-mono, monospace); background: var(--sw-surface-2); color: var(--sw-text-2); }
    .outline button.on .num { background: var(--sw-lime); color: #151a02; }
    .outline button.done .num { background: color-mix(in srgb, var(--sw-lime) 22%, transparent); color: var(--sw-lime); }
    .outline .txt { min-width: 0; } .outline b { display: block; font-size: 14px; font-weight: 600; }
    .outline small { color: var(--sw-text-3); font-size: 12px; } .outline em { font-style: normal; color: var(--sw-text-2); }
    .lesson { display: grid; gap: 16px; min-width: 0; }
    .player { padding: 0; overflow: hidden; aspect-ratio: 16 / 10; background: #000; }
    .player video { width: 100%; height: 100%; display: block; background: #000; }
    .novideo { height: 100%; display: grid; place-content: center; justify-items: center; gap: 8px; color: var(--sw-text-2); text-align: center; padding: 24px; }
    .info { padding: 20px 22px; }
    .info .head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
    .info h2 { margin: 2px 0 4px; font-size: 22px; }
    .note { display: flex; gap: 8px; align-items: center; color: var(--sw-text-2); font-size: 13px; margin: 12px 0 0; }
    .steps { list-style: none; margin: 16px 0 0; padding: 0; display: grid; gap: 6px; }
    .steps button { width: 100%; display: grid; grid-template-columns: 28px 1fr auto; gap: 12px; align-items: start; text-align: left; padding: 10px 12px; border-radius: 12px;
      background: var(--sw-surface-2); border: 1px solid transparent; color: var(--sw-text); font-size: 14px; line-height: 1.45; cursor: pointer; }
    .steps button:disabled { cursor: default; }
    .steps button:not(:disabled):hover { border-color: var(--sw-line); }
    .steps .now button { border-color: color-mix(in srgb, var(--sw-lime) 55%, transparent); background: color-mix(in srgb, var(--sw-lime) 8%, var(--sw-surface-2)); }
    .steps .n { width: 24px; height: 24px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font: 600 11px/1 var(--sw-mono, monospace); background: var(--sw-surface); color: var(--sw-text-2); }
    .steps .now .n { background: var(--sw-lime); color: #151a02; }
    .steps time { color: var(--sw-text-3); font: 500 12px/1.9 var(--sw-mono, monospace); }
    .nav { display: flex; justify-content: space-between; gap: 10px; margin-top: 16px; }
    @media (max-width: 1000px) { .layout { grid-template-columns: 1fr; } .outline { position: static; } }
  `],
})
export class TutorialPage {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly store = inject(OpsStore);
  readonly id = input<string>();
  readonly videoRef = viewChild<ElementRef<HTMLVideoElement>>('video');

  readonly chapters = signal<Chapter[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly videoError = signal(false);
  readonly time = signal(0);
  readonly done = signal<Set<string>>(new Set());

  readonly current = computed(() => this.chapters().find((c) => c.id === this.id()) ?? this.chapters()[0] ?? null);
  readonly index = computed(() => Math.max(0, this.chapters().indexOf(this.current()!)));
  readonly activeStep = computed(() => {
    const steps = this.current()?.steps ?? [];
    let a = -1;
    steps.forEach((s, i) => { if (s.at != null && this.time() >= s.at) a = i; });
    return a;
  });
  readonly doneCount = computed(() => this.chapters().filter((c) => this.done().has(c.id)).length);
  readonly pct = computed(() => (this.chapters().length ? Math.round((this.doneCount() / this.chapters().length) * 100) : 0));
  readonly totalMin = computed(() => Math.max(1, Math.round(this.chapters().reduce((a, c) => a + (c.duration ?? 0), 0) / 60)));

  private get key() { return 'sw.tutorial.done.' + (this.auth.user()?.id ?? 'anon'); }

  constructor() {
    this.load();
    // A new chapter starts from the top with a fresh player.
    effect(() => { this.current(); this.videoError.set(false); this.time.set(0); });
  }

  async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await fetch('tutorial/chapters.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { chapters: Chapter[] };
      this.chapters.set(data.chapters ?? []);
      try { this.done.set(new Set(JSON.parse(localStorage.getItem(this.key) ?? '[]'))); } catch { this.done.set(new Set()); }
    } catch {
      this.error.set('The tutorial could not be loaded. Check your connection and try again.');
    } finally {
      this.loading.set(false);
    }
  }

  allowed(c: Chapter) {
    const need = NEED[c.id];
    const s = this.store.scope();
    return !need || (!!s && need(s));
  }

  open(id: string) { this.router.navigate(['/tutorial', id]); }
  go(d: number) {
    const next = this.chapters()[this.index() + d];
    if (next) this.open(next.id);
  }

  markDone(id: string) {
    const s = new Set(this.done()); s.add(id);
    this.done.set(s);
    try { localStorage.setItem(this.key, JSON.stringify([...s])); } catch { /* private mode: progress lasts this visit */ }
  }

  seek(s: Step) {
    const v = this.videoRef()?.nativeElement;
    if (!v || s.at == null) return;
    v.currentTime = s.at;
    v.play().catch(() => undefined);
  }

  fmt(sec: number) {
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }
}
