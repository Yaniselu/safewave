# SAFEWAVE: festival intelligence and safety platform

> HackStage AI 2026, Challenge 04: Live & Festivals

SAFEWAVE gives a festival two connected tools:

| | Who | What |
|---|---|---|
| **SAFEWAVE Mobile** (`/`) | Participants | **Turn-by-turn walking navigation** around crowds and closures, **friends on the map**, **live line-up with delays** and reminders, **Velo AI** chat, live crowd heatmap, help requests with GPS, reports, alerts, evacuation mode |
| **SAFEWAVE Control** (`/control/`) | Staff, managers, admins | Live operations dashboard: incidents with AI triage, help queue, alerts, team dispatch, **line-up control**, **closures and evacuation**, **accounts and audit log**, analytics, AI assistant |

They share one Spring Boot backend, one PostgreSQL database and one real-time channel (WebSocket/STOMP). Something reported on a phone shows up in the control room in about a second, and the organizer's answer goes back to that phone the same way.

<p align="center">
  <img src="docs/screenshots/mobile-showcase.png" alt="SAFEWAVE Mobile: home, turn-by-turn navigation, friends on the live crowd map, line-up with delays" width="860">
</p>
<p align="center"><sub>SAFEWAVE Mobile: home · turn-by-turn walk to the toilets · friends on the live crowd map · line-up with live delays</sub></p>

![SAFEWAVE Control overview](docs/screenshots/control-overview.png)
<p align="center"><sub>SAFEWAVE Control: live operations overview</sub></p>

## The demo in 60 seconds

1. **Ana** (participant) reports *"Crowd pushing near the Main Stage barrier"* with a photo.
2. The report appears on the **Control** overview straight away. The incident counter goes up without a reload.
3. **AI triage** classifies it as `Crowded area / HIGH` with a confidence score and the keywords it used. It links 3 similar reports from the last 30 minutes and raises an attention insight (*"Main Stage: 3 similar crowded area reports"*), together with a crowd-risk forecast for the zone.
4. **Elena** (operations manager) reviews the AI suggestion, assigns Mihai's medical team and publishes a public update.
5. Ana's phone shows *"Your report is being handled"* in real time.

The AI only advises. **It never dispatches anyone and never lowers a priority a human set.** Every suggestion shows its reasoning, its evidence and which engine produced it.

## Features

**Participant (mobile, Angular + Ionic)**
- **1:1 festival map in MapLibre GL + three.js**: the festival grounds are rebuilt in real 3D from the official Nibiru 2026 site plan and its georeferenced 3D map, with textured ground at true scale (paving, stone slabs, wooden decks, lawns, event turf, asphalt), lit low-poly models and night lighting (lamps, string lights over the food court, LED-trimmed stages with moving beams, a turning ferris wheel): every stage (deck, LED wall, truss, roof), kiosk with its awning, bar, ride (ferris wheel, drop tower, pendulum), sports court, planet sculpture, dome, ~350 trees, the camping with its tents, the parking with cars and buses, the fences, barriers and 135 street lamps. Around it are the real Costinești streets, buildings, beach and sea from bundled OpenStreetMap data, so it works fully offline with no tile server. Vendor and stage names are generic ("Bar 07", "Pizza 2"). Zones are coloured live green → yellow → red with a density heatmap, stages are lit in 3D, and routes are drawn with an animated line. Pinch, rotate and tilt like any map app; respects reduced motion.
- **Walking navigation on a 1:1 map**: "Where to?" search or one tap on Food / Toilets / Water / Medical. The app finds the shortest route on the festival's real walkway network (Dijkstra on the device) and goes around packed zones when the detour is short, showing minutes, metres and what it avoided. The walkway network (~1,170 nodes) is traced from the paved paths of the official Nibiru 2026 plan, with access corridors to the camping and the beach and short cuts across open ground (weighted slower than paths).
- **Velo AI**, the festival assistant: ask in Romanian or English ("vreau la food court", "where is it less crowded?"). It answers from live festival data (zones, places, crowd estimates, alerts) and offers one-tap actions: draw the route, open Help, Report or Lost & found. It runs on **Google Gemini** on the server when `GEMINI_API_KEY` is set, otherwise on transparent rule-based answers. Possible emergencies always get **"Call 112 now"** first, whatever the model says.
- Report an issue: category, zone (pin on the map or GPS), description, photo. The photo is re-encoded on the server and its EXIF/GPS data is stripped.
- Help request in 3 steps: **choose who to call** (medics, security, festival staff, info team), say what's happening with a short description and quick phrases, share location. The chosen team is notified directly. **Not a replacement for 112.**
- **Ticket verification**: link the ticket code to the account (one ticket, one account, stored only as a hash). Verified holders get a festival pass card; staff see a "ticket" badge on their help requests.
- **Simple home screen**: Where to?, one-tap nearest food / toilets / water / medical, Velo AI suggestions based on what's happening now, live attendance with the busiest and calmest areas.
- **Staff mode** (staff accounts): a *Tasks* tab with their assignments, one tap for "On my way" → "On site" → "Resolved" with a note the participant sees, duty status, and open requests for their team they can take.
- Sign in with Apple / Continue with Google buttons (need the native shell, see [docs/APP-STORE.md](docs/APP-STORE.md)), in-app account deletion, privacy policy and terms.
- Official alerts and personal notifications delivered live; an inbox; lost & found; event feedback.
- **Line-up**: who is on each stage right now (with progress), what's next, the full schedule by day and stage, **delays and cancellations shown live** (pushed by the organizer), a festival-wide notice banner, starred favourites and a **local reminder 15 minutes before** each favourite set (re-planned when a set moves). Artists are fictional demo data.
- **Squad (friends on the map)**: add friends with a code, share your location for 1 h / 3 h / until 6 am or go **ghost**. Friends appear on the map with their initials, GPS **accuracy ring** and **heading arrow**; positions older than 3 minutes fade. One tap walks you to a friend (the route follows them as they move) or drops a **meeting point** everyone sees. Positions are only sent while sharing, throttled, and only to accepted friends.
- **Turn-by-turn GPS**: "Start" on any route gives a turn banner ("in 11 m turn left"), a camera that follows you, voice prompts, a haptic tap before each turn and arrival detection. Routes avoid **closed paths and zones** set by the organizer. Off site, a labelled **Demo walk** plays the route.
- **Evacuation mode**: when the organizer starts an evacuation every phone switches to a full-screen red page with the route to the nearest exit around closures, plus Call 112 and Help.
- **Feels like an app**: no pinch/double-tap zoom, native haptics, notifications and status bar in the iOS shell.

**Daily rewards (mobile)**
- **Check-in streak**: one tap a day, 10 points on day one up to 40 from day seven. Miss a day and the streak starts over.
- **Daily festival wheel** (sunset-stage design with LED bulbs) with 12 slices: 20 / 30 / 50 / 100 points, an extra spin, real vouchers (free water 4%, free coffee 2.5%, 15% off merch 1%) and a **VIP Lounge jackpot (0.5%)**, plus three "no win" slices. The draw happens on the server (`SecureRandom`, weights out of 1000, 38% of spins win nothing); the app only animates it and shows the exact odds.
- **Daily missions** (check in, spin, check the crowd map, plan a route, ask Velo AI) with a bonus for finishing all of them; **14 badges** for streaks, luck, navigation and the shop.
- **Wallet limit of 2,000 points**: anything earned above it is lost, so points get spent. **Shop** with concrete rewards, each saying where to use it: *Food & drink* (free water 150, coffee 250, lemonade 300, 15 lei off food 450), *Comfort* (phone charging 300, locker for the night 500, fast-lane entry 900), *Experiences* (photo booth 350, 15% off merch 600, VIP Lounge pass 1,800), an extra spin and profile-photo frames. The wallet shows the next reward you're saving for. Vouchers get a single-use 8-character code that staff check in Control → *Vouchers*.
- Reports and help requests are deliberately **never rewarded**, so points can't encourage false reports.

**Organizer (control, Angular)**
- Overview: KPIs, live map with incident pins, zone density list, AI briefing, live activity feed, crowd-risk forecast.
- Incidents: filters, AI triage, priority, assignment, internal notes, public updates, related reports, full timeline.
- Help queue showing **which team the participant asked for** (pre-selected when dispatching) and whether they hold a verified ticket; alerts with an AI-drafted message and a phone preview, teams and members, lost & found matching, and a natural-language **AI assistant** grounded in live festival data.
- Analytics with an **organizer row**: ticket holders in the app (and ticket-code import), who participants call, help response time, requests waiting over 10 minutes, staff on duty.
- **Notification centre** (bell in the top bar): every new report, help request, alert, lost & found item, closure and evacuation arrives live with an unread badge. Optional sound for urgent items and desktop notifications when the tab is in the background; clicking one opens the right page. After a dropped connection both apps re-sync on their own.
- **Lost & found detail**: open any item to see its photo full size, who reported it, where and when, the matched item, and mark it returned, closed or reopened.
- Responsive down to phones (the sidebar becomes a bottom bar).
- **Role-scoped access (least privilege)**: management (admins, managers, the Command Center team) sees the whole festival; every other staff member only sees their own team's work. A medic sees medical reports and medical help requests, Security sees crowding and safety, Crowd Operations sees queues, crowding and infrastructure, the Info desk sees lost items and lost & found, and anything assigned to you personally is always visible. Enforced on the server for every list, detail, action, photo and **live event** (each field team has its own WebSocket topic, so a medic's browser never receives a lost-item report); the menu and pages adapt to it. Festival-wide analytics, feedback, the AI assistant and the festival review are for management only.
- **Tutorial (Control → Learn)**: a short course in 12 chapters, in the order you would learn the job: sign in, read the dashboard, handle an incident with AI triage, dispatch help, send an alert, team and assignments, closures and evacuation, lost & found, line-up, analytics and the AI assistant, the festival review, and roles. Every chapter has a video recorded from the real app (`e2e/tutorial-videos.mjs`, Playwright + ffmpeg) and the same steps as text; tapping a step jumps the video there. Progress is kept per user on the device.
- **Analytics crowd heatmap**: *When each zone was crowded* shows one row per zone and one square per time slot, in the same colours as the live map (free, busy, crowded, very busy), with three takeaways on top: the most crowded zone and when, how long zones were very busy (85%+), and the rush hour. Ranges: 6 h, 24 h, 48 h or the whole event; the slot size adapts so the grid stays readable.
- **Festival review (end-of-festival AI report, management only)**: one click reads every incident, help request, lost & found item, alert, closure, crowd peak, team workload and participant rating, then produces what went well, problems and risks, ranked recommendations for next year (area, impact, effort), things worth adding, notes per zone and per team, the busiest hours and data caveats. Generated in the background (Claude, or the rule-based engine without a key), printable as PDF. Advice only; nothing is changed or dispatched.
- Simulation panel (managers only), clearly labelled **SIMULATED**, for crowd-surge demos.
- **Line-up control**: live cards per stage, schedule table, one-click delay +5/+15/+30 (optionally cascading to the following sets), delay with a note, cancel/restore, add/edit/delete sets, festival notice banner (info / delay / warning) and "most saved" artists. Every change reaches phones in real time.
- **Safety**: close a whole zone or a stretch of walkway picked with two clicks on the map (navigation routes around it immediately), list and reopen closures, start/end an **evacuation** (type EVACUATE to confirm).
- **Admin**: accounts (search, role filter, change role, reset password with a one-time temporary password, disable/enable, create staff), **audit log** with filters and CSV export, change your own password.

**AI (backend)**
- With `ANTHROPIC_API_KEY` set it uses **Claude** (`claude-opus-5-5`, with server-side refusal fallback). Without the key it uses a transparent **rule-based engine** (English and Romanian keywords, Jaccard similarity, linear-trend forecast). The UI always shows which engine answered.
- Classification, duplicate/similar detection, priority suggestion, attention insights, zone summaries, alert drafts, briefing, crowd-risk forecast, assistant.
- Effective priority = `max(human, AI)`. Participant text is wrapped as untrusted data in the prompts (prompt-injection hardening).

## Screenshots

All screenshots are taken from the running app (demo data, simulated crowd sensors).

<p align="center">
  <img src="docs/screenshots/mobile-more.png" alt="Route to the toilets, friends and location sharing, Velo AI" width="650">
</p>
<p align="center"><sub>Route around the crowds · friends, ghost mode and meeting points · Velo AI assistant</sub></p>

| Line-up control | Closures & evacuation |
|---|---|
| ![Line-up control](docs/screenshots/control-lineup.png) | ![Safety](docs/screenshots/control-safety.png) |
| **Incidents with AI triage** | **Analytics** |
| ![Incidents](docs/screenshots/control-incidents.png) | ![Analytics](docs/screenshots/control-analytics.png) |

## Run it locally

### Option A: Docker Compose (closest to production)

```bash
cp .env.example .env
```

Set `SAFEWAVE_JWT_SECRET` in `.env` (`openssl rand -base64 48`) and pick a `DATABASE_PASSWORD`, then:

```bash
docker compose up --build
```

Open http://localhost:8080 (mobile) and http://localhost:8080/control/ (control room).

### Option B: from source

Requirements: **Java 21**, **Maven 3.9+**, **Node 22**, **PostgreSQL 16**.

```bash
createdb safewave && psql -c "CREATE USER safewave WITH PASSWORD 'safewave_dev'; GRANT ALL ON DATABASE safewave TO safewave; ALTER DATABASE safewave OWNER TO safewave;"
```

```bash
cd frontend && npm ci && npm run build:spring && cd ..
```

```bash
SAFEWAVE_SECURE_COOKIES=false mvn -f backend/pom.xml spring-boot:run
```

`build:spring` builds both apps and copies them into Spring's static resources, so a single server on `:8080` serves everything. Flyway creates the schema and the demo seeder loads the festival, zones, teams and sample incidents.

**Frontend hot reload:** keep the backend running and in `frontend/` run `npm run start:mobile` (http://localhost:4200) or `npm run start:control` (http://localhost:4201). Both proxy `/api` and `/ws` to `:8080`.

### Demo accounts

All demo accounts have one-tap login on the welcome/login screens.

| Role | Email | Password |
|---|---|---|
| Participant | `ana@demo.safewave.app` | `Festival2026!` |
| Operations manager | `elena.ops@demo.safewave.app` | `ControlRoom2026!` |
| Medical staff | `mihai.medic@demo.safewave.app` | `ControlRoom2026!` |

Log in to Control as Mihai to see the **Medical team view** (only medical work), and as Elena for the full view and *Festival review*. Staff accounts (Mihai) also get the *Tasks* tab in the mobile app. Demo ticket codes: `SW26-DEMO-0001` … `SW26-DEMO-0200` (1–20 are VIP).

Turn them off for a real event with `SAFEWAVE_DEMO=false`. The admin password is random and printed once in the logs, unless you set `SAFEWAVE_ADMIN_PASSWORD`.

### iOS Simulator (Xcode)

The iOS shell is in `frontend/ios` (Capacitor). With the server running on your Mac: `cd frontend && npm ci && npm run ios`, then Run in Xcode. Step by step: [docs/IOS.md](docs/IOS.md).

### Environment variables (all server-side)

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` / `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `jdbc:postgresql://localhost:5432/safewave` / `safewave` / `safewave_dev` | PostgreSQL |
| `SAFEWAVE_JWT_SECRET` | random in dev, **required in `prod`** | HS256 signing key (base64, ≥ 32 bytes) |
| `SAFEWAVE_SECURE_COOKIES` | `true` | Set `false` only for plain-HTTP localhost |
| `SAFEWAVE_ALLOWED_ORIGINS` | empty (same-origin only) | Extra CORS origins, such as a native shell |
| `ANTHROPIC_API_KEY` | empty | Turns on Claude; otherwise the rule-based engine runs |
| `SAFEWAVE_AI_MODEL` | `claude-opus-5-5` | Claude model |
| `GEMINI_API_KEY` | empty | Turns on Gemini for Velo AI (participant chat); otherwise rule-based answers |
| `SAFEWAVE_VELO_MODEL` | `gemini-2.5-flash` | Gemini model (if it is retired, the newest Flash model is picked automatically) |
| `SAFEWAVE_DEMO` / `SAFEWAVE_SIMULATOR` | `true` | Demo accounts and reset / crowd simulator |
| `SAFEWAVE_ADMIN_PASSWORD` | random | Fixed admin password |
| `SAFEWAVE_GOOGLE_CLIENT_IDS` | empty | Comma-separated Google OAuth client ids accepted for "Continue with Google" |
| `SAFEWAVE_APPLE_CLIENT_IDS` | empty | Comma-separated Apple bundle / Services ids accepted for "Sign in with Apple" |

**No secret is ever shipped to the browser.** The frontends hold no API keys. Claude and Gemini are called only from the backend.

## Tests

| What | Command |
|---|---|
| Backend unit tests (AI rules, priority, geo) | `mvn -f backend/pom.xml test` |
| API and authorization checks (22 assertions: roles, 401/403, forged tokens, security headers) | `cd e2e && npm install && node api-check.mjs` |
| Full live demo flow in two browsers (Playwright) | `cd e2e && node demo-flow.mjs` |

The e2e scripts expect the app on `http://localhost:8080` (override with `BASE_URL`). CI (`.github/workflows/ci.yml`) runs all of these against a real PostgreSQL and also builds the Docker image.

## Repository layout

```
backend/                 Spring Boot 4 (Java 21) modular monolith
  src/main/java/io/safewave/
    auth, security       JWT, refresh-token rotation, rate limiting, CSP, festival-scoped access
    report, help, alert  core domain + REST controllers
    crowd                crowd metrics + labelled simulator
    ai                   AiService, ClaudeEngine, RuleBasedEngine, insights
    realtime             STOMP config, auth interceptor, event publisher
    team, lostfound, feedback, notification, dashboard, files, demo, festival, user
  src/main/resources/db/migration   Flyway schema
frontend/                Angular 22 workspace
  projects/shared        design system, API client, auth, realtime, map (MapLibre GL)
  projects/mobile        SAFEWAVE Mobile (Ionic)
  projects/control       SAFEWAVE Control
e2e/                     Playwright demo flow + API/authz checks
tools/                   map data builders (build_site.py: festival grounds, venues, zones, walkways)
docs/                    architecture, decisions, jury Q&A, pitch, screenshots
Dockerfile, docker-compose.yml, .env.example
```

## Hosted demo

| | URL |
|---|---|
| SAFEWAVE Control (Vercel) | https://safewave-control.vercel.app |
| API (Render, Docker) | https://safewave-api.onrender.com (health: `/actuator/health/readiness`) |

Control is a static build on Vercel (`frontend/vercel.json`, `frontend/scripts/vercel-control.mjs`). `/api/*` is rewritten to the Render API so the refresh cookie stays first-party; the WebSocket connects straight to `wss://safewave-api.onrender.com/ws`. The API runs from the repo `Dockerfile` with Render Postgres; it accepts Render's `postgresql://` `DATABASE_URL`. `SAFEWAVE_ALLOWED_ORIGINS` must list the Vercel domain. The admin password is set with `SAFEWAVE_ADMIN_PASSWORD` on Render and should be changed from **Account → Change password** after the first login.

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, data model, real-time events, AI pipeline
- [SECURITY.md](SECURITY.md): threat model and controls
- [docs/DECISIONS.md](docs/DECISIONS.md): why REST, PostgreSQL, STOMP, a monolith, Angular/Ionic, MapLibre GL
- [docs/APP-STORE.md](docs/APP-STORE.md): what is ready for the App Store and what is left (native shell, real Apple/Google sign-in)
- [docs/JURY-QA.ro.md](docs/JURY-QA.ro.md): likely jury questions with answers (Romanian)
- [docs/PITCH.md](docs/PITCH.md): pitch script and live demo run sheet

## Main dependencies

Backend: Spring Boot 4.2 (Web, Security, OAuth2 Resource Server for JWT, Data JPA, WebSocket, Validation, Actuator), Flyway, PostgreSQL driver, Lombok, `anthropic-java`.
Frontend: Angular 22 (zoneless, signals), Ionic 9, MapLibre GL, `@stomp/stompjs`, Lucide icons, Fontsource fonts (self-hosted, so no third-party font CDN).

*Festival data (Costinești Summer Fest 2026), crowd densities and seeded incidents are simulated for the demo and labelled as such in the UI.*
