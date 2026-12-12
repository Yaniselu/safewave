import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input } from '@angular/core';

/** Animated number that rolls from its previous value (respects reduced motion). */
@Component({
  selector: 'sw-number',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'num' },
})
export class NumberTickerComponent {
  readonly value = input.required<number | null | undefined>();
  readonly suffix = input('');
  readonly decimals = input(0);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private current = 0;
  private frame = 0;

  constructor() {
    effect(() => {
      const target = this.value();
      const host = this.el.nativeElement;
      if (target === null || target === undefined) { host.textContent = '—'; return; }
      cancelAnimationFrame(this.frame);
      const from = this.current;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const dur = reduce || from === target ? 0 : 700;
      const start = performance.now();
      const step = (now: number) => {
        const t = dur ? Math.min(1, (now - start) / dur) : 1;
        const v = from + (target - from) * (1 - Math.pow(1 - t, 3));
        host.textContent = v.toLocaleString('en-US', { minimumFractionDigits: this.decimals(), maximumFractionDigits: this.decimals() }) + this.suffix();
        if (t < 1) this.frame = requestAnimationFrame(step);
        else this.current = target;
      };
      this.frame = requestAnimationFrame(step);
    });
  }
}
