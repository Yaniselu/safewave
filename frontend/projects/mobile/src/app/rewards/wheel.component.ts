import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ICONS, WheelSlice } from '@sw/shared';

const R = 150;          // slice radius
const TICKS = 60;

type IconNode = [string, Record<string, string | number>][];

/**
 * The daily wheel in the SAFEWAVE look: graphite slices on a fine bezel, each prize marked by a
 * slim colour band and its icon, a lime pointer and a glass hub. It only animates: the server has
 * already drawn the result and tells us which slice to stop on (`spinTo`).
 *
 * Performance: the disc is an HTML layer turned with a CSS transform (composited on the GPU, no
 * repaint per frame); no SVG filters, no per-slice gradients and no looping animations.
 */
@Component({
  selector: 'sw-wheel',
  template: `
    <div class="stage" [class.spinning]="spinning()" [class.won]="settled()">
      <div class="glow" aria-hidden="true"></div>

      <!-- bezel (static) -->
      <svg class="bezel" viewBox="-172 -172 344 344" aria-hidden="true">
        <circle r="169" class="ring" />
        <circle r="160.5" class="ring-in" />
        @for (t of ticks; track $index) {
          <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" [class.major]="t.major" />
        }
      </svg>

      <!-- disc (turns) -->
      <div class="disc" [style.transform]="'rotate(' + angle() + 'deg)'" [style.transition]="transition()" (transitionend)="done()">
        <svg viewBox="-172 -172 344 344" role="img" [attr.aria-label]="'Prize wheel with ' + slices().length + ' prizes'">
          @for (s of view(); track s.id; let i = $index) {
            <g [class.dim]="settled() && winner() !== i">
              <path [attr.d]="s.d" [attr.fill]="s.base" />
              @if (s.color) { <path [attr.d]="s.band" [attr.fill]="s.color" /> }
              <g [attr.transform]="'rotate(' + s.mid + ')'">
                <g [attr.transform]="'translate(-9.5 -128) scale(0.8)'" [attr.stroke]="s.iconInk" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  @for (n of s.icon; track $index) {
                    @switch (n[0]) {
                      @case ('path') { <path [attr.d]="n[1]['d']" /> }
                      @case ('circle') { <circle [attr.cx]="n[1]['cx']" [attr.cy]="n[1]['cy']" [attr.r]="n[1]['r']" /> }
                      @case ('line') { <line [attr.x1]="n[1]['x1']" [attr.y1]="n[1]['y1']" [attr.x2]="n[1]['x2']" [attr.y2]="n[1]['y2']" /> }
                      @case ('rect') { <rect [attr.x]="n[1]['x']" [attr.y]="n[1]['y']" [attr.width]="n[1]['width']" [attr.height]="n[1]['height']" [attr.rx]="n[1]['rx']" /> }
                      @case ('polyline') { <polyline [attr.points]="n[1]['points']" /> }
                      @case ('polygon') { <polygon [attr.points]="n[1]['points']" /> }
                      @case ('ellipse') { <ellipse [attr.cx]="n[1]['cx']" [attr.cy]="n[1]['cy']" [attr.rx]="n[1]['rx']" [attr.ry]="n[1]['ry']" /> }
                    }
                  }
                </g>
                <!-- Label along the radius, reading from the rim towards the hub. -->
                <g transform="translate(0 -78) rotate(-90)">
                  <text text-anchor="middle" [attr.dy]="s.points ? 2 : 5" [class]="s.points ? 'num' : s.color ? 'lbl' : 'lbl muted'">{{ s.big }}</text>
                  @if (s.points) { <text text-anchor="middle" dy="13" class="unit">PTS</text> }
                </g>
              </g>
            </g>
          }
          <!-- slice dividers on top -->
          @for (s of view(); track s.id) { <line x1="0" y1="0" [attr.x2]="s.ex" [attr.y2]="s.ey" class="div" /> }
          <circle r="150" class="edge" />
          @if (settled()) { <path [attr.d]="view()[winner()!].d" class="hit" /> }
        </svg>
      </div>

      <!-- hub (static, tappable) -->
      <button class="hub" type="button" (click)="hubTap.emit()" [disabled]="spinning()" aria-label="Spin the wheel">
        <svg viewBox="-24 -14 48 28" aria-hidden="true">
          <path d="M-17 -4 q4.25 -6 8.5 0 t8.5 0 t8.5 0 t8.5 0" />
          <path d="M-17 5 q4.25 -6 8.5 0 t8.5 0 t8.5 0 t8.5 0" class="soft" />
        </svg>
        <span>SPIN</span>
      </button>

      <!-- pointer (static) -->
      <svg class="pointer" viewBox="0 0 36 40" aria-hidden="true">
        <path d="M18 38 L5 9 Q4 4 9 3 H27 Q32 4 31 9 Z" />
        <circle cx="18" cy="11" r="3.2" class="pin" />
      </svg>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .stage { position: relative; width: min(84vw, 340px); aspect-ratio: 1; margin: 22px auto 6px; contain: layout paint; }
    .glow { position: absolute; inset: -8%; border-radius: 50%; pointer-events: none;
      background: radial-gradient(circle, rgba(214, 243, 60, .13) 0%, rgba(214, 243, 60, .04) 45%, transparent 68%); transition: opacity .6s; opacity: .7; }
    .spinning .glow, .won .glow { opacity: 1; }
    svg { display: block; width: 100%; height: 100%; overflow: visible; }
    .bezel { position: absolute; inset: 0; }
    .ring { fill: #17181b; stroke: rgba(255, 255, 255, .1); stroke-width: 1; }
    .ring-in { fill: none; stroke: rgba(0, 0, 0, .55); stroke-width: 3; }
    .bezel line { stroke: rgba(255, 255, 255, .16); stroke-width: 1.1; stroke-linecap: round; }
    .bezel line.major { stroke: rgba(255, 255, 255, .38); stroke-width: 1.6; }
    .disc { position: absolute; inset: 0; transform-origin: 50% 50%; backface-visibility: hidden; }
    .spinning .disc { will-change: transform; }
    .div { stroke: rgba(255, 255, 255, .09); stroke-width: 1; }
    .edge { fill: none; stroke: rgba(255, 255, 255, .14); stroke-width: 1.2; }
    .num { font: 760 24px/1 var(--sw-font-display); letter-spacing: -.02em; fill: #f4f5f7; }
    .lbl { font: 680 15px/1 var(--sw-font-display); letter-spacing: .005em; fill: #eef0f3; }
    .lbl.muted { fill: rgba(238, 240, 243, .38); font-weight: 560; }
    .unit { font: 650 8.5px/1 var(--sw-font); letter-spacing: .18em; fill: rgba(238, 240, 243, .5); }
    .dim { opacity: .3; transition: opacity .45s; }
    .hit { fill: rgba(214, 243, 60, .07); stroke: #d6f33c; stroke-width: 2.6; stroke-linejoin: round; }
    .hub { position: absolute; left: 50%; top: 50%; width: 23%; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%;
      border: 2px solid #d6f33c; background: radial-gradient(circle at 50% 30%, #2a2c32, #101114 75%); color: #d6f33c; cursor: pointer;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; padding: 0;
      box-shadow: 0 0 0 6px rgba(16, 17, 20, .85), 0 10px 26px rgba(0, 0, 0, .55), 0 0 22px rgba(214, 243, 60, .18);
      transition: transform .15s var(--sw-ease, ease), opacity .2s; -webkit-tap-highlight-color: transparent; }
    .hub svg { width: 46%; height: auto; }
    .hub path { fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; }
    .hub path.soft { opacity: .5; }
    .hub span { font: 800 10.5px/1 var(--sw-font-display); letter-spacing: .22em; padding-left: .22em; }
    .hub:active:not(:disabled) { transform: translate(-50%, -50%) scale(.95); }
    .hub:disabled { cursor: default; }
    .hub:focus-visible { outline: 2px solid #fff; outline-offset: 4px; }
    .pointer { position: absolute; left: 50%; top: -6px; width: 30px; height: 34px; transform: translateX(-50%); transform-origin: 50% 25%;
      filter: drop-shadow(0 4px 6px rgba(0, 0, 0, .55)); }
    .pointer path { fill: #d6f33c; stroke: #0c0c0d; stroke-width: 2.2; stroke-linejoin: round; }
    .pointer .pin { fill: #0c0c0d; }
    .spinning .pointer { animation: sw-tick .12s ease-in-out infinite alternate; }
    @keyframes sw-tick { from { transform: translateX(-50%) rotate(-7deg); } to { transform: translateX(-50%) rotate(5deg); } }
    @media (prefers-reduced-motion: reduce) { .spinning .pointer { animation: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WheelComponent {
  readonly slices = input.required<WheelSlice[]>();
  readonly stopped = output<void>();
  readonly hubTap = output<void>();

  readonly angle = signal(0);
  readonly spinning = signal(false);
  readonly transition = signal('none');
  readonly winner = signal<number | null>(null);
  readonly settled = computed(() => this.winner() !== null && !this.spinning());

  readonly ticks = Array.from({ length: TICKS }, (_, i) => {
    const a = (i / TICKS) * Math.PI * 2, major = i % 5 === 0;
    const r0 = major ? 156 : 158, r1 = 165;
    return { x1: Math.sin(a) * r0, y1: -Math.cos(a) * r0, x2: Math.sin(a) * r1, y2: -Math.cos(a) * r1, major };
  });

  readonly view = computed(() => {
    const list = this.slices();
    const n = list.length || 1, step = 360 / n;
    const arc = (r: number, a0: number, a1: number) =>
      `${(Math.cos(a0) * r).toFixed(2)} ${(Math.sin(a0) * r).toFixed(2)} A${r} ${r} 0 0 1 ${(Math.cos(a1) * r).toFixed(2)} ${(Math.sin(a1) * r).toFixed(2)}`;
    return list.map((s, i) => {
      const a0 = (i * step - 90) * (Math.PI / 180), a1 = ((i + 1) * step - 90) * (Math.PI / 180);
      const d = `M0 0 L${arc(R, a0, a1)} Z`;
      // Slim colour band along the rim marks the prize.
      const band = `M${arc(R, a0, a1)} L${(Math.cos(a1) * (R - 7)).toFixed(2)} ${(Math.sin(a1) * (R - 7)).toFixed(2)} A${R - 7} ${R - 7} 0 0 0 ${(Math.cos(a0) * (R - 7)).toFixed(2)} ${(Math.sin(a0) * (R - 7)).toFixed(2)} Z`;
      return {
        id: s.id, d, band, mid: i * step + step / 2, color: s.color,
        base: !s.color ? '#121316' : i % 2 ? '#1d1e22' : '#232429',
        iconInk: s.color ?? 'rgba(238,240,243,.3)',
        big: s.kind === 'POINTS' ? String(s.points) : s.shortLabel,
        points: s.kind === 'POINTS',
        icon: (ICONS[s.icon] ?? ICONS['star'] ?? []) as IconNode,
        ex: (Math.cos(a0) * R).toFixed(2), ey: (Math.sin(a0) * R).toFixed(2),
      };
    });
  });

  /** Spins at least 6 full turns and stops inside slice `index`, a little off centre. */
  spinTo(index: number, reducedMotion = false) {
    const n = this.slices().length || 1, step = 360 / n;
    const jitter = (Math.random() - 0.5) * step * 0.55;
    const target = 360 - (index * step + step / 2) + jitter;
    const current = this.angle();
    const base = current - (((current % 360) + 360) % 360);
    this.winner.set(index);
    this.spinning.set(true);
    this.transition.set(reducedMotion ? 'transform .6s ease-out' : 'transform 5.6s cubic-bezier(0.12, 0.72, 0.06, 1)');
    this.angle.set(base + (reducedMotion ? 1 : 7) * 360 + target);
  }

  done() {
    if (!this.spinning()) return;
    this.spinning.set(false);
    this.stopped.emit();
  }
}
