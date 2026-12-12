import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { WheelSlice } from '@sw/shared';

const R = 150;

/**
 * The daily wheel, drawn as SVG. It only animates: the server has already drawn the result
 * and tells us which slice to stop on (`spinTo`).
 */
@Component({
  selector: 'sw-wheel',
  template: `
    <div class="wrap" [class.spinning]="spinning()">
      <div class="glow"></div>
      <svg viewBox="-160 -160 320 320" role="img" [attr.aria-label]="'Prize wheel with ' + slices().length + ' slices'">
        <defs>
          <radialGradient id="hub" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#2c2e34" /><stop offset="1" stop-color="#121316" /></radialGradient>
          <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity=".5" /></filter>
        </defs>
        <circle r="158" fill="#121316" stroke="rgba(255,255,255,.14)" stroke-width="1.5" />
        <g [style.transform]="'rotate(' + angle() + 'deg)'" [style.transition]="transition()" (transitionend)="done()">
          @for (s of paths(); track s.id; let i = $index) {
            <path [attr.d]="s.d" [attr.fill]="s.fill" stroke="#0c0c0d" stroke-width="2" />
            <g [attr.transform]="'rotate(' + s.mid + ')'">
              <text y="-104" text-anchor="middle" class="big" [attr.fill]="s.ink">{{ s.big }}</text>
              @if (s.small) { <text y="-86" text-anchor="middle" class="small" [attr.fill]="s.ink">{{ s.small }}</text> }
            </g>
          }
          @for (b of bulbs; track $index) {
            <circle [attr.cx]="b[0]" [attr.cy]="b[1]" r="3.2" class="bulb" [style.animation-delay]="($index % 2) * 0.45 + 's'" />
          }
        </g>
        <circle r="34" fill="url(#hub)" stroke="rgba(255,255,255,.18)" stroke-width="1.5" filter="url(#soft)" />
        <text y="6" text-anchor="middle" class="hub">SPIN</text>
      </svg>
      <svg class="pointer" viewBox="0 0 40 48" aria-hidden="true"><path d="M20 46 L4 10 A17 17 0 1 1 36 10 Z" fill="#d6f33c" stroke="#0c0c0d" stroke-width="3" /><circle cx="20" cy="14" r="5" fill="#0c0c0d" /></svg>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .wrap { position: relative; width: min(78vw, 320px); aspect-ratio: 1; margin: 0 auto; }
    svg { width: 100%; height: 100%; display: block; overflow: visible; }
    g { transform-origin: 0 0; transform-box: view-box; }
    .glow { position: absolute; inset: 6%; border-radius: 50%; background: radial-gradient(circle, rgba(214,243,60,.22), transparent 65%); filter: blur(18px); transition: opacity .4s; opacity: .55; }
    .spinning .glow { opacity: 1; }
    .big { font: 760 19px/1 var(--sw-font-display); letter-spacing: -.01em; }
    .small { font: 650 9.5px/1 var(--sw-font); letter-spacing: .06em; text-transform: uppercase; opacity: .85; }
    .hub { font: 800 12px/1 var(--sw-font-display); fill: #d6f33c; letter-spacing: .12em; }
    .bulb { fill: #fff4c2; animation: sw-bulb 0.9s ease-in-out infinite alternate; }
    @keyframes sw-bulb { from { opacity: .35; } to { opacity: 1; } }
    .pointer { position: absolute; left: 50%; top: -14px; width: 34px; height: 42px; transform: translateX(-50%); filter: drop-shadow(0 6px 10px rgba(0,0,0,.6)); }
    .spinning .pointer { animation: sw-tick .12s ease-in-out infinite alternate; }
    @keyframes sw-tick { from { transform: translateX(-50%) rotate(-7deg); } to { transform: translateX(-50%) rotate(5deg); } }
    @media (prefers-reduced-motion: reduce) { .bulb, .spinning .pointer { animation: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WheelComponent {
  readonly slices = input.required<WheelSlice[]>();
  readonly stopped = output<void>();

  readonly angle = signal(0);
  readonly spinning = signal(false);
  readonly transition = signal('none');

  readonly bulbs = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [Math.sin(a) * 152, -Math.cos(a) * 152];
  });

  readonly paths = computed(() => {
    const list = this.slices();
    const n = list.length || 1, step = 360 / n;
    return list.map((s, i) => {
      const a0 = (i * step - 90) * (Math.PI / 180), a1 = ((i + 1) * step - 90) * (Math.PI / 180);
      const d = `M0 0 L${(Math.cos(a0) * R).toFixed(2)} ${(Math.sin(a0) * R).toFixed(2)} A${R} ${R} 0 0 1 ${(Math.cos(a1) * R).toFixed(2)} ${(Math.sin(a1) * R).toFixed(2)} Z`;
      const nothing = s.kind === 'NOTHING';
      const [big, small] = s.kind === 'POINTS' ? [String(s.points), s.id === 'jackpot' ? 'jackpot' : 'pts']
        : s.kind === 'EXTRA_SPIN' ? ['+1', 'spin'] : s.kind === 'STREAK_SHIELD' ? ['🛡', 'shield'] : s.kind === 'VOUCHER' ? ['💧', 'water'] : ['✕', 'no win'];
      const fill = nothing ? (i % 2 ? '#24252b' : '#1c1d22') : s.color;
      return { id: s.id, d, mid: i * step + step / 2, fill, ink: nothing ? 'rgba(243,244,239,.55)' : '#111214', big, small };
    });
  });

  /** Spins at least 5 full turns and stops inside slice `index`, a little off centre. */
  spinTo(index: number, reducedMotion = false) {
    const n = this.slices().length || 1, step = 360 / n;
    const jitter = (Math.random() - 0.5) * step * 0.6;
    const target = 360 - (index * step + step / 2) + jitter;
    const current = this.angle();
    const base = current - (((current % 360) + 360) % 360);
    const turns = reducedMotion ? 1 : 6;
    this.spinning.set(true);
    this.transition.set(reducedMotion ? 'transform .6s ease-out' : 'transform 5.2s cubic-bezier(0.12, 0.72, 0.08, 1)');
    this.angle.set(base + turns * 360 + target);
  }

  done() {
    if (!this.spinning()) return;
    this.spinning.set(false);
    this.stopped.emit();
  }
}
