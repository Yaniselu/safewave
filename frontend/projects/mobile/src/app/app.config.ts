import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { PreloadAllModules, provideRouter, withComponentInputBinding, withPreloading } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { AuthService, SW_CLIENT, authInterceptor } from '@sw/shared';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideIonicAngular({ mode: 'ios', animated: true }),
    provideRouter(routes, withComponentInputBinding(), withPreloading(PreloadAllModules)),
    provideHttpClient(withInterceptors([authInterceptor])),
    { provide: SW_CLIENT, useValue: 'mobile' },
    // Restore a session from the refresh cookie before the first route is resolved.
    provideAppInitializer(() => inject(AuthService).refresh().then(() => undefined)),
  ],
};
