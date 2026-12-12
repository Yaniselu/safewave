import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ICONS, WheelSlice } from '@sw/shared';

const R = 150;
const BULBS = 32;

type IconNode = [string, Record<string, string | number>][];

/**
 * The daily wheel, styled as a festival stage at sunset: an LED rim that chases while it spins,
 * sunset-coloured prize slices with clear icons, Black Sea "wave" slices for no-win, and the
 * SAFEWAVE wave on the hub. It only animates: the server has already drawn the result and tells
 * us which slice to stop on (`spinTo`).
 */
@Component({
  selector: 'sw-wheel',
  template: `
    <div class="stage" [class.spinning]="spinning()" [class.won]="winner() !== null && !spinning()">
      <div class="rays" aria-hidden="true"></div>
      <div class="halo" aria-hidden="true"></div>
      <svg viewBox="-172 -172 344 344" role="img" [attr.aria-label]="'Prize wheel with ' + slices().length + ' prizes'">
        <defs>
          <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#3b3f4a" /><stop offset=".5" stop-color="#15171c" /><stop offset="1" stop-color="#2c2f38" />
          </linearGradient>
          <radialGradient id="shade" r="50%">
            <stop offset=".25" stop-color="#000" stop-opacity=".45" /><stop offset=".7" stop-color="#000" stop-opacity="0" />
          </radialGradient>
          <radialGradient id="hubg" cx="50%" cy="35%" r="65%"><stop offset="0" stop-color="#2f323b" /><stop offset="1" stop-color="#0e0f12" /></radialGradient>
          <pattern id="waves" width="22" height="10" patternUnits="userSpaceOnUse">
            <path d="M0 6 Q5.5 1 11 6 T22 6" fill="none" stroke="rgba(54,197,240,.22)" stroke-width="1.4" />
          </pattern>
          @for (s of view(); track s.id) {
            @if (s.color) {
              <radialGradient [attr.id]="'g-' + s.id" cx="0" cy="0" r="150" gradientUnits="userSpaceOnUse">
                <stop offset=".25" [attr.stop-color]="s.dark" /><stop offset="1" [attr.stop-color]="s.color" />
              </radialGradient>
            }
          }
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>

        <!-- rim -->
        <circle r="168" fill="url(#rim)" />
        <circle r="168" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="1" />
        @for (b of bulbs; track $index) {
          <circle [attr.cx]="b[0]" [attr.cy]="b[1]" r="3.6" class="bulb" [class.alt]="$index % 2 === 1" [style.--i]="$index" />
        }

        <g class="wheel" [style.transform]="'rotate(' + angle() + 'deg)'" [style.transition]="transition()" (transitionend)="done()">
          @for (s of view(); track s.id; let i = $index) {
            <path [attr.d]="s.d" [attr.fill]="s.color ? 'url(#g-' + s.id + ')' : '#141a26'" />
            @if (!s.color) { <path [attr.d]="s.d" fill="url(#waves)" /> }
            <path [attr.d]="s.d" fill="none" stroke="rgba(255,236,170,.55)" stroke-width="1.2" />
            <g [attr.transform]="'rotate(' + s.mid + ')'" [class.dim]="winner() !== null && !spinning() && winner() !== i">
              <g [attr.transform]="'translate(-11 -132) scale(0.92)'" [attr.stroke]="s.ink" fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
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
              <!-- Text runs along the radius so longer labels fit the slice. -->
              <g transform="translate(0 -80) rotate(-90)">
                <text text-anchor="middle" [attr.dy]="s.points ? 1 : 5" [class]="s.points ? 'num' : 'lbl'" [attr.fill]="s.ink">{{ s.big }}</text>
                @if (s.points) { <text text-anchor="middle" dy="12" class="unit" [attr.fill]="s.ink">points</text> }
              </g>
            </g>
          }
          <circle r="150" fill="url(#shade)" pointer-events="none" />
          @if (winner() !== null && !spinning()) {
            <path [attr.d]="view()[winner()!].d" class="hit" />
          }
        </g>

        <!-- hub -->
        <g class="hub" (click)="hubTap.emit()" role="button" aria-label="Spin">
          <circle r="40" fill="#d6f33c" opacity=".18" filter="url(#glow)" />
          <circle r="36" fill="url(#hubg)" stroke="#d6f33c" stroke-width="2.5" />
          <path d="M-17 -6 q4.25 -6 8.5 0 t8.5 0 t8.5 0 t8.5 0" fill="none" stroke="#d6f33c" stroke-width="3" stroke-linecap="round" />
          <path d="M-17 3 q4.25 -6 8.5 0 t8.5 0 t8.5 0 t8.5 0" fill="none" stroke="#d6f33c" stroke-width="3" stroke-linecap="round" opacity=".55" />
          <text y="20" text-anchor="middle" class="hubt">SPIN</text>
        </g>
      </svg>
      <!-- guitar-pick pointer -->
      <svg class="pointer" viewBox="0 0 44 52" aria-hidden="true">
        <path d="M22 50 C10 36 3 24 3 14 C3 6 11 2 22 2 C33 2 41 6 41 14 C41 24 34 36 22 50 Z" fill="#d6f33c" stroke="#0c0c0d" stroke-width="3" />
        <path d="M14 12 q4 -4 8 0 t8 0" fill="none" stroke="#151a02" stroke-width="2.4" stroke-linecap="round" />
      </svg>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .stage { position: relative; width: min(84vw, 340px); aspect-ratio: 1; margin: 18px auto 4px; }
    svg { position: relative; width: 100%; height: 100%; display: block; overflow: visible; }
    .wheel { transform-origin: 0 0; transform-box: view-box; }
    .rays { position: absolute; inset: -16%; border-radius: 50%; opacity: .5;
      background: repeating-conic-gradient(from 0deg, rgba(255,170,90,.16) 0 6deg, transparent 6deg 18deg);
      mask: radial-gradient(circle, #000 30%, transparent 70%); animation: sw-rays 40s linear infinite; }
    .spinning .rays { animation-duration: 6s; opacity: .8; }
    @keyframes sw-rays { to { transform: rotate(360deg); } }
    .halo { position: absolute; inset: 2%; border-radius: 50%; background: radial-gradient(circle, rgba(255,95,162,.28), rgba(255,138,61,.12) 45%, transparent 70%); filter: blur(22px); }
    .num { font: 800 23px/1 var(--sw-font-display); letter-spacing: -.02em; }
    .lbl { font: 760 15px/1 var(--sw-font-display); letter-spacing: .01em; }
    .unit { font: 650 8.5px/1 var(--sw-font); letter-spacing: .14em; text-transform: uppercase; opacity: .8; }
    .dim { opacity: .35; transition: opacity .4s; }
    .hit { fill: rgba(255,255,255,.14); stroke: #fff; stroke-width: 3; animation: sw-hit 1s ease-in-out infinite alternate; }
    @keyframes sw-hit { from { stroke-opacity: .35; } to { stroke-opacity: 1; } }
    .bulb { fill: #ffe7a3; opacity: .45; animation: sw-twinkle 1.6s ease-in-out infinite; }
    .bulb.alt { fill: #ff8fc4; animation-delay: .8s; }
    @keyframes sw-twinkle { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
    .spinning .bulb { animation: sw-chase .64s linear infinite; animation-delay: calc(var(--i) * -0.02s); }
    @keyframes sw-chase { 0%, 70%, 100% { opacity: .25; } 10% { opacity: 1; fill: #fff; } }
    .won .bulb { animation: sw-flash .35s steps(2) 6; }
    @keyframes sw-flash { 50% { opacity: 1; fill: #fff; } }
    .hub { cursor: pointer; }
    .hub:active { transform: scale(.96); }
    .hubt { font: 800 11px/1 var(--sw-font-display); fill: #d6f33c; letter-spacing: .2em; }
    .pointer { position: absolute; left: 50%; top: -8px; width: 38px; height: 46px; transform: translateX(-50%); transform-origin: 50% 20%;
      filter: drop-shadow(0 6px 10px rgba(0,0,0,.6)) drop-shadow(0 0 10px rgba(214,243,60,.35)); }
    .spinning .pointer { animation: sw-tick .11s ease-in-out infinite alternate; }
    @keyframes sw-tick { from { transform: translateX(-50%) rotate(-9deg); } to { transform: translateX(-50%) rotate(6deg); } }
    @media (prefers-reduced-motion: reduce) { .rays, .bulb, .spinning .bulb, .spinning .pointer, .hit, .won .bulb { animation: none; } }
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

  readonly bulbs = Array.from({ length: BULBS }, (_, i) => {
    const a = (i / BULBS) * Math.PI * 2;
    return [Math.sin(a) * 160, -Math.cos(a) * 160];
  });

  readonly view = computed(() => {
    const list = this.slices();
    const n = list.length || 1, step = 360 / n;
    return list.map((s, i) => {
      const a0 = (i * step - 90) * (Math.PI / 180), a1 = ((i + 1) * step - 90) * (Math.PI / 180);
      const d = `M0 0 L${(Math.cos(a0) * R).toFixed(2)} ${(Math.sin(a0) * R).toFixed(2)} A${R} ${R} 0 0 1 ${(Math.cos(a1) * R).toFixed(2)} ${(Math.sin(a1) * R).toFixed(2)} Z`;
      const light = s.color ? luminance(s.color) > 0.55 : false;
      return {
        id: s.id, d, mid: i * step + step / 2, color: s.color, dark: s.color ? shade(s.color, 0.45) : null,
        ink: !s.color ? 'rgba(160,215,240,.75)' : light ? '#16130a' : '#ffffff',
        big: s.kind === 'POINTS' ? String(s.points) : s.shortLabel,
        points: s.kind === 'POINTS',
        icon: (ICONS[s.icon] ?? ICONS['star'] ?? []) as IconNode,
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

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function luminance(hex: string) { const [r, g, b] = rgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
function shade(hex: string, k: number) { const [r, g, b] = rgb(hex); return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`; }
