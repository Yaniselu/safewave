import { InjectionToken } from '@angular/core';

/** Which app is talking to the API. Sent as X-SafeWave-Client; selects the refresh cookie. */
export type ClientApp = 'mobile' | 'control';
export const SW_CLIENT = new InjectionToken<ClientApp>('SW_CLIENT');
