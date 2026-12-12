import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** SAFEWAVE wordmark: a lime disc with a two-line wave that doubles as a signal/pulse glyph. */
@Component({
  selector: 'sw-brand',
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#d6f33c" />
      <path d="M6.5 13.5c3.2-3.6 6-3.6 9.5 0s6.3 3.6 9.5 0" stroke="#151a02" stroke-width="2.6" fill="none" stroke-linecap="round" />
      <path d="M6.5 19.5c3.2-3.6 6-3.6 9.5 0s6.3 3.6 9.5 0" stroke="#151a02" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".55" />
    </svg>
    @if (label()) {
      <span class="wm label">SafeWave</span>
      @if (sub()) { <span class="sub label">{{ sub() }}</span> }
    }
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; gap: 10px; }
    .wm { font: 620 19px/1 var(--sw-font-display); letter-spacing: -0.02em; color: var(--sw-text); }
    .sub { font: 520 11px/1 var(--sw-font); color: var(--sw-text-3); border-left: 1px solid var(--sw-line-strong); padding-left: 10px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandComponent {
  readonly size = input(28);
  readonly label = input(true);
  readonly sub = input<string | null>(null);
}
