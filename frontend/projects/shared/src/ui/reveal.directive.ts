import { Directive, ElementRef, OnDestroy, OnInit, inject } from '@angular/core';

/**
 * Scroll-reveal: the element fades and rises into place the first time it enters the viewport
 * (styles in _base.scss; stagger with style="--d: n"). Respects prefers-reduced-motion via CSS.
 */
@Directive({ selector: '[swReveal]' })
export class RevealDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private io: IntersectionObserver | null = null;

  ngOnInit() {
    const node = this.el.nativeElement;
    if (typeof IntersectionObserver === 'undefined') { node.classList.add('in'); return; }
    this.io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { node.classList.add('in'); this.io?.disconnect(); }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
    this.io.observe(node);
  }

  ngOnDestroy() { this.io?.disconnect(); }
}
