import { Injectable, signal } from '@angular/core';

/** A shared ticking clock so "x min ago" labels refresh without per-component timers. */
@Injectable({ providedIn: 'root' })
export class ClockService {
  readonly now = signal(Date.now());
  constructor() {
    setInterval(() => this.now.set(Date.now()), 20_000);
  }
}
