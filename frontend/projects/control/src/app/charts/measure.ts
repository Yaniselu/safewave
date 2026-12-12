import { DestroyRef, ElementRef, inject, signal } from '@angular/core';

/** Tracks the host element's width so SVG charts draw in real pixels (crisp text, no stretching). */
export function hostWidth(fallback = 640) {
  const el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  const width = signal(fallback);
  const ro = new ResizeObserver((entries) => {
    const w = Math.round(entries[0].contentRect.width);
    if (w > 0) width.set(w);
  });
  ro.observe(el);
  inject(DestroyRef).onDestroy(() => ro.disconnect());
  return width;
}
