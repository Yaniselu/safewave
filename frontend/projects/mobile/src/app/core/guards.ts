import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '@sw/shared';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? true : inject(Router).parseUrl('/welcome');
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? inject(Router).parseUrl('/') : true;
};

export const festivalGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (!auth.isLoggedIn()) return inject(Router).parseUrl('/welcome');
  return auth.user()?.selectedFestivalId ? true : inject(Router).parseUrl('/festivals');
};

/** Field tasks are for festival staff. */
export const staffGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.hasRole('STAFF', 'MANAGER', 'ADMIN') ? true : inject(Router).parseUrl('/home');
};
