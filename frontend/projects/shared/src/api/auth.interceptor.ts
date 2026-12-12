import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { SW_CLIENT } from './client';

/** Adds the client header and bearer token to API calls; transparently refreshes once on 401. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);
  const auth = inject(AuthService);
  const client = inject(SW_CLIENT);
  const router = inject(Router);
  const isAuthCall = req.url.startsWith('/api/auth/');

  const withAuth = (r: HttpRequest<unknown>) => {
    let headers = r.headers.set('X-SafeWave-Client', client);
    const t = auth.token();
    if (t && !isAuthCall) headers = headers.set('Authorization', `Bearer ${t}`);
    return r.clone({ headers });
  };

  const send = () => next(withAuth(req));
  const start = !isAuthCall && auth.token() && auth.tokenExpiresSoon() ? from(auth.refresh()).pipe(switchMap(() => send())) : send();

  return start.pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401 && !isAuthCall) {
        return from(auth.refresh()).pipe(
          switchMap((ok) => {
            if (ok) return send();
            router.navigateByUrl('/login');
            return throwError(() => err);
          }),
        );
      }
      return throwError(() => err);
    }),
  );
};
