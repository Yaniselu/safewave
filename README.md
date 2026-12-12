# SAFEWAVE: festival intelligence and safety platform

> HackStage AI 2026, Challenge 04: Live & Festivals

SAFEWAVE gives a festival two connected tools:

| | Who | What |
|---|---|---|
| **SAFEWAVE Mobile** (`/`) | Participants | Live crowd heatmap, reports with photos, help requests with GPS, official alerts, lost & found, feedback |
| **SAFEWAVE Control** (`/control/`) | Staff, managers, admins | Live operations dashboard: incidents, help queue, AI insights, alerts, team dispatch, analytics, AI assistant |

They share one Spring Boot backend, one PostgreSQL database and one real-time channel (WebSocket/STOMP). Something reported on a phone shows up in the control room in about a second, and the organizer's answer goes back to that phone the same way.

![Control overview](docs/screenshots/control-overview.png)

<p align="center">
  <img src="docs/screenshots/mobile-trio.png" alt="Mobile app" width="720">
</p>

## The demo in 60 seconds

1. **Ana** (participant) reports *"Crowd pushing near the Main Stage barrier"* with a photo.
2. The report appears on the **Control** overview straight away. The incident counter goes up without a reload.
3. **AI triage** classifies it as `Crowded area / HIGH` with a confidence score and the keywords it used. It links 3 similar reports from the last 30 minutes and raises an attention insight (*"Main Stage: 3 similar crowded area reports"*), together with a crowd-risk forecast for the zone.
4. **Elena** (operations manager) reviews the AI suggestion, assigns Mihai's medical team and publishes a public update.
5. Ana's phone shows *"Your report is being handled"* in real time.

The AI only advises. **It never dispatches anyone and never lowers a priority a human set.** Every suggestion shows its reasoning, its evidence and which engine produced it.

## Features

**Participant (mobile, Angular + Ionic)**
- Detailed festival map (MapLibre GL): stages, gates, medical points, water, toilets and exits. A live crowd **heatmap** runs green → yellow → red with 3D extruded zones.
- Report an issue: category, zone (pin on the map or GPS), description, photo. The photo is re-encoded on the server and its EXIF/GPS data is stripped.
- Help request with precise location and a status timeline. **Not a replacement for 112.** An Emergency screen with 112 instructions is always one tap away.
- Official alerts and personal notifications delivered live; an inbox; lost & found; event feedback.

**Organizer (control, Angular)**
- Overview: KPIs, live map with incident pins, zone density list, AI briefing, live activity feed, crowd-risk forecast.
- Incidents: filters, AI triage, priority, assignment, internal notes, public updates, related reports, full timeline.
- Help queue, alerts with an AI-drafted message and a phone preview, teams and members, analytics charts, lost & found matching, and a natural-language **AI assistant** grounded in live festival data.
- Simulation panel (managers only), clearly labelled **SIMULATED**, for crowd-surge demos.

**AI (backend)**
- With `ANTHROPIC_API_KEY` set it uses **Claude** (`claude-opus-5-5`, with server-side refusal fallback). Without the key it uses a transparent **rule-based engine** (English and Romanian keywords, Jaccard similarity, linear-trend forecast). The UI always shows which engine answered.
- Classification, duplicate/similar detection, priority suggestion, attention insights, zone summaries, alert drafts, briefing, crowd-risk forecast, assistant.
- Effective priority = `max(human, AI)`. Participant text is wrapped as untrusted data in the prompts (prompt-injection hardening).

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

Turn them off for a real event with `SAFEWAVE_DEMO=false`. The admin password is random and printed once in the logs, unless you set `SAFEWAVE_ADMIN_PASSWORD`.

### Environment variables (all server-side)

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` / `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `jdbc:postgresql://localhost:5432/safewave` / `safewave` / `safewave_dev` | PostgreSQL |
| `SAFEWAVE_JWT_SECRET` | random in dev, **required in `prod`** | HS256 signing key (base64, ≥ 32 bytes) |
| `SAFEWAVE_SECURE_COOKIES` | `true` | Set `false` only for plain-HTTP localhost |
| `SAFEWAVE_ALLOWED_ORIGINS` | empty (same-origin only) | Extra CORS origins, such as a native shell |
| `ANTHROPIC_API_KEY` | empty | Turns on Claude; otherwise the rule-based engine runs |
| `SAFEWAVE_AI_MODEL` | `claude-opus-5-5` | Claude model |
| `SAFEWAVE_DEMO` / `SAFEWAVE_SIMULATOR` | `true` | Demo accounts and reset / crowd simulator |
| `SAFEWAVE_ADMIN_PASSWORD` | random | Fixed admin password |

**No secret is ever shipped to the browser.** The frontends hold no API keys. Claude is called only from the backend.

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
  projects/shared        design system, API client, auth, realtime, map (MapLibre)
  projects/mobile        SAFEWAVE Mobile (Ionic)
  projects/control       SAFEWAVE Control
e2e/                     Playwright demo flow + API/authz checks
tools/                   map data builder
docs/                    architecture, decisions, jury Q&A, pitch, screenshots
Dockerfile, docker-compose.yml, .env.example
```

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, data model, real-time events, AI pipeline
- [SECURITY.md](SECURITY.md): threat model and controls
- [docs/DECISIONS.md](docs/DECISIONS.md): why REST, PostgreSQL, STOMP, a monolith, Angular/Ionic, MapLibre
- [docs/JURY-QA.ro.md](docs/JURY-QA.ro.md): likely jury questions with answers (Romanian)
- [docs/PITCH.md](docs/PITCH.md): pitch script and live demo run sheet

## Main dependencies

Backend: Spring Boot 4.2 (Web, Security, OAuth2 Resource Server for JWT, Data JPA, WebSocket, Validation, Actuator), Flyway, PostgreSQL driver, Lombok, `anthropic-java`.
Frontend: Angular 22 (zoneless, signals), Ionic 9, MapLibre GL 6, `@stomp/stompjs`, Lucide icons, Fontsource fonts (self-hosted, so no third-party font CDN).

*Festival data (Costinești Summer Fest 2026), crowd densities and seeded incidents are simulated for the demo and labelled as such in the UI.*
