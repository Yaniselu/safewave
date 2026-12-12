import { HttpClient } from '@angular/common/http';
import { DestroyRef, Directive, ElementRef, effect, inject, input } from '@angular/core';

/**
 * Object URLs of protected images, shared by every <img> that shows the same file. Uploaded
 * files are immutable (a new photo gets a new id), so caching them for the session is safe.
 */
const cache = new Map<string, { url: Promise<string>; refs: number }>();

/**
 * `<img [swSecureSrc]="url">`: loads images served by the API (`/api/files/...`) through
 * HttpClient, so the auth interceptor adds the bearer token. A plain `src` cannot carry the
 * token (it lives only in memory), which made every uploaded photo, including profile photos,
 * fail with 401. Other URLs (blob:, data:, assets) are set directly.
 */
@Directive({ selector: 'img[swSecureSrc]' })
export class SecureSrcDirective {
  readonly swSecureSrc = input<string | null | undefined>(null);

  private readonly el = inject<ElementRef<HTMLImageElement>>(ElementRef);
  private readonly http = inject(HttpClient);
  private current: string | null = null;

  constructor() {
    effect(() => this.load(this.swSecureSrc() ?? null));
    inject(DestroyRef).onDestroy(() => this.release());
  }

  private load(src: string | null) {
    if (src === this.current) return;
    this.release();
    this.current = src;
    const img = this.el.nativeElement;
    if (!src) { img.removeAttribute('src'); return; }
    if (!src.startsWith('/api/')) { img.src = src; return; }

    img.classList.add('sw-img-loading');
    let entry = cache.get(src);
    if (!entry) {
      const url = new Promise<string>((resolve, reject) => {
        this.http.get(src, { responseType: 'blob' }).subscribe({
          next: (b) => resolve(URL.createObjectURL(b)),
          error: (e) => { cache.delete(src); reject(e); },
        });
      });
      entry = { url, refs: 0 };
      cache.set(src, entry);
    }
    entry.refs++;
    entry.url
      .then((u) => { if (this.current === src) img.src = u; })
      .catch(() => { if (this.current === src) img.removeAttribute('src'); })
      .finally(() => img.classList.remove('sw-img-loading'));
  }

  private release() {
    const src = this.current;
    this.current = null;
    if (!src) return;
    const entry = cache.get(src);
    if (!entry) return;
    entry.refs--;
    // Keep a few recent ones (the avatar shows on several screens); revoke the rest.
    if (entry.refs <= 0 && cache.size > 40) {
      cache.delete(src);
      entry.url.then((u) => URL.revokeObjectURL(u)).catch(() => undefined);
    }
  }
}
