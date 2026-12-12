import { HttpErrorResponse } from '@angular/common/http';
import { ApiProblem } from './models';

/** Turns any thrown error into a short, user-safe message. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'You appear to be offline. Check your connection and try again.';
    const p = err.error as ApiProblem | null;
    if (p?.fields) {
      const first = Object.values(p.fields)[0];
      if (first) return first;
    }
    if (p?.detail) return p.detail;
    if (err.status === 429) return 'Too many requests. Please wait a moment.';
  }
  return fallback;
}

export function fieldErrors(err: unknown): Record<string, string> {
  if (err instanceof HttpErrorResponse) return (err.error as ApiProblem | null)?.fields ?? {};
  return {};
}
