# Run SAFEWAVE Mobile in Xcode (iOS Simulator)

The iOS app is a Capacitor 8 shell in `frontend/ios` (Swift Package Manager, no CocoaPods).
It loads the app from a SAFEWAVE server, the same origin as the API, so sign-in cookies,
WebSockets and the security headers work exactly as in the browser, and no key or secret is
bundled into the app. The iOS Simulator shares your Mac's network, so `http://localhost:8080`
is the server running on your Mac.

## You need

- A Mac with **Xcode** (App Store) and its iOS Simulator
- **Docker Desktop** (runs PostgreSQL and the server)
- **Node.js 22 or newer** and **git**

## 1. Get the code

```bash
git clone https://github.com/Yaniselu/safewave.git
cd safewave
```

## Fastest: use the live server (no Docker)

The deployed server already serves the app, so you only need Xcode and Node.js:

```bash
cd safewave/frontend
npm ci
SAFEWAVE_SERVER_URL=https://safewave-api.onrender.com npm run ios
```

Then pick an iPhone simulator in Xcode and press Run (⌘R). The first open can take up to a minute
if the server was asleep. Works on a real iPhone too (HTTPS).

## 2. Or start the server on your Mac

```bash
cp .env.example .env
```

In `.env`, set `SAFEWAVE_JWT_SECRET` to the output of `openssl rand -base64 48`.
Optional: put your Gemini key in `GEMINI_API_KEY` for Velo AI. `.env` stays on your Mac and is never committed.

```bash
docker compose up --build
```

The first build takes a few minutes. It is ready when http://localhost:8080 opens in Safari.

## 3. Open the app in Xcode

In a second terminal:

```bash
cd safewave/frontend
npm ci
npm run ios
```

`npm run ios` builds the web app, syncs the iOS project and opens it in Xcode.
In Xcode, wait until "Resolving Package Graph" finishes (it downloads Capacitor once), pick an
iPhone simulator at the top and press **Run** (⌘R). No Apple developer account is needed for the simulator.

In the app, tap **Try the demo as Ana**.

## Tips

- **Real location on the festival grounds:** in the Simulator menu choose
  Features → Location → Custom Location… and enter `43.962573`, `28.644874` (Gate A).
  Directions then start from that point instead of the labelled demo location.
- **The app shows a blank or "cannot connect" page:** the server is not running.
  Check http://localhost:8080 in Safari and look at the `docker compose` output.
- **You changed frontend code:** the shell shows what the server serves, so rebuild the server
  (`docker compose up --build`). For quick iteration, run `npm run start:mobile` (port 4200,
  proxies `/api` to 8080) and start the shell with `SAFEWAVE_SERVER_URL=http://localhost:4200 npm run ios`.
- **A real iPhone:** it can't reach your Mac's `localhost`. Deploy the server behind HTTPS, then
  `SAFEWAVE_SERVER_URL=https://<your-server> npm run ios`, choose your Team under
  Signing & Capabilities and run on the device.

For the App Store, see [APP-STORE.md](APP-STORE.md).
