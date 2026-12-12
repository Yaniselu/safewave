import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '@sw/shared';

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
