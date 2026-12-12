import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// Browsers refuse (and log) vibration before the first tap. Haptics are a nicety, so skip them until then.
const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
if (typeof nav.vibrate === 'function' && nav.userActivation) {
  const vibrate = nav.vibrate.bind(nav);
  nav.vibrate = ((pattern: VibratePattern) => (nav.userActivation!.hasBeenActive ? vibrate(pattern) : false)) as Navigator["vibrate"];
}

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
