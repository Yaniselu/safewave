import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';

/** One GPS reading. `heading` is degrees clockwise from north when the device knows it. */
export interface Fix { lat: number; lng: number; accuracy: number; heading: number | null; speed: number | null; at: number; }

/**
 * Native device features through Capacitor (iOS shell), with browser fallbacks so the same
 * build also works as a web page: haptics, local notifications, high-accuracy GPS and compass.
 */
@Injectable({ providedIn: 'root' })
export class NativeService {
  readonly native = Capacitor.isNativePlatform();
  private notifyAllowed: boolean | null = null;
  private webTimers = new Map<number, ReturnType<typeof setTimeout>>();

  init() {
    if (this.native) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => undefined);
    }
    // Safari ignores user-scalable=no; block pinch and double-tap zoom so it behaves like an app.
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  }

  tap() { Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined); }
  thud() { Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined); }
  success() { Haptics.notification({ type: NotificationType.Success }).catch(() => undefined); }
  warning() { Haptics.notification({ type: NotificationType.Warning }).catch(() => undefined); }
  error() { Haptics.notification({ type: NotificationType.Error }).catch(() => undefined); }

  /** Asks once for permission to show notifications outside the app. */
  async allowNotifications(): Promise<boolean> {
    if (this.notifyAllowed !== null) return this.notifyAllowed;
    try {
      if (this.native) {
        const p = await LocalNotifications.checkPermissions();
        this.notifyAllowed = p.display === 'granted' || (await LocalNotifications.requestPermissions()).display === 'granted';
      } else if ('Notification' in window) {
        this.notifyAllowed = Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted';
      } else {
        this.notifyAllowed = false;
      }
    } catch {
      this.notifyAllowed = false;
    }
    return this.notifyAllowed;
  }

  /** A system notification now (lock screen / banner). The in-app toast is shown separately. */
  async notify(key: string, title: string, body: string) {
    await this.schedule(key, title, body, null);
  }

  /** A system notification at `at` (or now). Re-scheduling the same key replaces it. */
  async schedule(key: string, title: string, body: string, at: Date | null) {
    if (!(await this.allowNotifications())) return;
    const id = notificationId(key);
    if (this.native) {
      await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => undefined);
      await LocalNotifications.schedule({
        notifications: [{ id, title, body, schedule: at ? { at, allowWhileIdle: true } : undefined, extra: { key } }],
      }).catch(() => undefined);
      return;
    }
    clearTimeout(this.webTimers.get(id));
    const show = () => { try { new Notification(title, { body, tag: key, icon: 'favicon.svg' }); } catch { /* unsupported */ } };
    const delay = at ? at.getTime() - Date.now() : 0;
    if (delay <= 0) show();
    else if (delay < 2 ** 31 - 1) this.webTimers.set(id, setTimeout(show, delay));
  }

  async cancel(key: string) {
    const id = notificationId(key);
    clearTimeout(this.webTimers.get(id));
    this.webTimers.delete(id);
    if (this.native) await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => undefined);
  }

  /** Continuous high-accuracy GPS. Returns a function that stops watching. */
  watch(onFix: (f: Fix) => void, onError?: (message: string) => void): () => void {
    let stopped = false;
    let heading: number | null = null;
    const compass = (e: DeviceOrientationEvent) => {
      const h = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading
        ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
      if (h != null && !Number.isNaN(h)) heading = h;
    };
    window.addEventListener('deviceorientation', compass, true);
    const emit = (c: GeolocationCoordinates | { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null }) =>
      onFix({ lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, heading: c.heading ?? heading, speed: c.speed ?? null, at: Date.now() });

    let stop: () => void = () => undefined;
    if (this.native) {
      let watchId: string | null = null;
      Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 15_000, maximumAge: 2_000 }, (p, err) => {
        if (stopped) return;
        if (p) emit(p.coords);
        else if (err) onError?.(String(err.message ?? err));
      }).then((id) => { watchId = id; if (stopped) Geolocation.clearWatch({ id }); })
        .catch((e) => onError?.(String(e?.message ?? e)));
      stop = () => { if (watchId) Geolocation.clearWatch({ id: watchId }); };
    } else if ('geolocation' in navigator) {
      const id = navigator.geolocation.watchPosition((p) => !stopped && emit(p.coords), (e) => onError?.(e.message),
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 2_000 });
      stop = () => navigator.geolocation.clearWatch(id);
    } else {
      onError?.('Location is not available on this device');
    }
    return () => { stopped = true; stop(); window.removeEventListener('deviceorientation', compass, true); };
  }
}

/** Local notification ids must be 32-bit integers; derive a stable one from a string key. */
export function notificationId(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 1) % 2_000_000_000;
}
