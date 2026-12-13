import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, OpsScope } from '@sw/shared';
import { OpsStore } from './ops.store';

/** Client-side convenience only: every /api/ops call is authorized again on the server. */
export const organizerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() && auth.isOrganizer() ? true : inject(Router).parseUrl('/login');
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() && auth.isOrganizer() ? inject(Router).parseUrl('/overview') : true;
};

export const managerOnly = (): boolean => inject(AuthService).hasRole('MANAGER', 'ADMIN');

/** Accounts and the audit log are for administrators (the server enforces it on every call too). */
export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.hasRole('ADMIN') ? true : inject(Router).parseUrl('/overview');
};

/**
 * Pages a team does not need (a medic does not need lost &amp; found, only management sees festival-wide
 * analytics). Convenience only: the server refuses the data to anyone outside the scope.
 */
export const scopeGuard = (allowed: (s: OpsScope) => boolean): CanActivateFn => async () => {
  const store = inject(OpsStore);
  const router = inject(Router);
  await store.ensureLoaded();
  const s = store.scope();
  return s && allowed(s) ? true : router.parseUrl('/overview');
};
