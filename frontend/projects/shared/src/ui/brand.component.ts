import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** SAFEWAVE wordmark: a three-line wave that doubles as a signal/pulse glyph. */
@Component({
  selector: 'sw-brand',
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#0d1a2e" />
      <path d="M5 13c3.5-4 6.5-4 10 0s6.5 4 10 0" stroke="#2ee6ff" stroke-width="2.6" fill="none" stroke-linecap="round" />
      <path d="M5 19c3.5-4 6.5-4 10 0s6.5 4 10 0" stroke="#3d7bff" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".9" />
      <circle cx="25.5" cy="9" r="2.4" fill="#ff4d6d" />
    </svg>
    @if (label()) {
      <span class="wm">SAFE<span>WAVE</span></span>
      @if (sub()) { <span class="sub">{{ sub() }}</span> }
    }
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; gap: 9px; }
    .wm { font: 800 17px/1 var(--sw-font-display); letter-spacing: 0.04em; }
    .wm span { color: var(--sw-cyan); }
    .sub { font: 600 10px/1 var(--sw-font-mono); letter-spacing: 0.16em; color: var(--sw-text-3); border-left: 1px solid var(--sw-line-strong); padding-left: 9px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandComponent {
  readonly size = input(28);
  readonly label = input(true);
  readonly sub = input<string | null>(null);
}
