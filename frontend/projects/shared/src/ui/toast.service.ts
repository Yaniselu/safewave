import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';
import { IconComponent } from './icon.component';

export interface Toast { id: number; kind: 'info' | 'success' | 'error' | 'alert'; title: string; body?: string; }

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private seq = 0;

  show(kind: Toast['kind'], title: string, body?: string, ms = 4500) {
    const t = { id: ++this.seq, kind, title, body };
    this.toasts.update((l) => [...l.slice(-3), t]);
    setTimeout(() => this.dismiss(t.id), ms);
  }
  success(title: string, body?: string) { this.show('success', title, body); }
  error(title: string, body?: string) { this.show('error', title, body, 6000); }
  info(title: string, body?: string) { this.show('info', title, body); }
  dismiss(id: number) { this.toasts.update((l) => l.filter((t) => t.id !== id)); }
}

@Component({
  selector: 'sw-toasts',
  imports: [IconComponent],
  template: `
    @for (t of toasts.toasts(); track t.id) {
      <div class="toast {{ t.kind }}" role="status" (click)="toasts.dismiss(t.id)">
        <sw-icon [name]="icon(t.kind)" [size]="18" />
        <div><div class="t">{{ t.title }}</div>@if (t.body) { <div class="b">{{ t.body }}</div> }</div>
      </div>
    }
  `,
  styles: [`
    :host { position: fixed; z-index: 10000; left: 50%; transform: translateX(-50%); top: calc(env(safe-area-inset-top, 0px) + 12px);
      display: flex; flex-direction: column; gap: 8px; width: min(420px, calc(100vw - 24px)); pointer-events: none; }
    .toast { pointer-events: auto; display: flex; gap: 10px; align-items: flex-start; padding: 13px 16px; border-radius: 20px;
      background: rgba(26, 27, 29, 0.82); -webkit-backdrop-filter: var(--sw-glass-blur); backdrop-filter: var(--sw-glass-blur); border: 1px solid var(--sw-line-strong); box-shadow: 0 18px 40px -16px #000;
      animation: in 0.35s var(--sw-ease); cursor: pointer; }
    .toast.success sw-icon { color: var(--sw-green); } .toast.error sw-icon { color: var(--sw-red); }
    .toast.info sw-icon { color: var(--sw-cyan); } .toast.alert { border-color: rgba(255, 201, 61, 0.45); } .toast.alert sw-icon { color: var(--sw-yellow); }
    .t { font-weight: 620; font-size: 14px; } .b { font-size: 13px; color: var(--sw-text-2); margin-top: 2px; }
    @keyframes in { from { opacity: 0; transform: translateY(-10px) scale(0.98); } to { opacity: 1; transform: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastHostComponent {
  readonly toasts = inject(ToastService);
  icon(k: Toast['kind']) {
    return k === 'success' ? 'circle-check' : k === 'error' ? 'circle-alert' : k === 'alert' ? 'megaphone' : 'info';
  }
}
