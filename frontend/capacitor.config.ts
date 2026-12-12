import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Native iOS shell for SAFEWAVE Mobile (see docs/IOS.md).
 *
 * The app loads straight from a SAFEWAVE server, the same origin as the API, so sign-in cookies,
 * WebSockets and the Content-Security-Policy work exactly as in the browser and no API key or
 * secret is ever bundled into the app.
 *  - iOS Simulator: the default http://localhost:8080 is the server running on your Mac
 *    (docker compose up). The simulator shares the Mac's network.
 *  - A real iPhone: build with SAFEWAVE_SERVER_URL=https://<your deployment> (HTTPS only).
 */
const serverUrl = process.env['SAFEWAVE_SERVER_URL'] ?? 'http://localhost:8080';

const config: CapacitorConfig = {
  appId: 'app.safewave.festival',
  appName: 'SAFEWAVE',
  webDir: 'dist/mobile',
  backgroundColor: '#111214',
  server: {
    url: serverUrl,
    // Plain HTTP is allowed only for the local development server.
    cleartext: serverUrl.startsWith('http://localhost') || serverUrl.startsWith('http://127.0.0.1'),
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#111214',
    // Ionic scrolls inside each screen; the web view itself never scrolls or bounces like a page.
    scrollEnabled: false,
  },
  plugins: {
    StatusBar: { style: 'DARK', overlaysWebView: true },
    LocalNotifications: { iconColor: '#d4ff3f' },
  },
};

export default config;
