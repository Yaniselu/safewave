# Architecture

```
 ┌─────────────────────┐        ┌──────────────────────┐
 │ SAFEWAVE Mobile     │        │ SAFEWAVE Control     │
 │ Angular + Ionic     │        │ Angular              │
 │ served at /         │        │ served at /control/  │
 └─────────┬───────────┘        └──────────┬───────────┘
           │ HTTPS REST (JSON)  +  WSS STOMP (/ws)      │
           └──────────────────┬────────────────────────┘
                     ┌────────▼─────────────────────────────┐
                     │ Spring Boot 4 modular monolith       │
                     │  security · auth · REST controllers  │
                     │  domain services · AI · realtime     │
                     │  crowd simulator · audit             │
                     └────────┬──────────────────┬──────────┘
                              │ JPA / Flyway     │ HTTPS (server only)
                     ┌────────▼───────┐   ┌──────▼─────────┐
                     │ PostgreSQL 16  │   │ Claude API     │
                     │                │   │ (optional)     │
                     └────────────────┘   └────────────────┘
```

A single deployable: the Spring jar serves both SPAs, the REST API and the WebSocket endpoint from one origin. Running on one origin removes most CORS and cookie complexity.

## Backend modules (`io.safewave.*`)

| Package | Responsibility |
|---|---|
| `security` | Filter chain, JWT encode/decode, CSP and other headers, rate limiter, `AccessService` (festival-scoped authorization) |
| `auth` | Register, login with lockout, refresh-token rotation with reuse detection, logout, demo one-tap |
| `festival` | Festivals, zones, venues, map GeoJSON, current crowd |
| `crowd` | Crowd metrics and the **labelled** simulator (5 s tick, surge injection for demos) |
| `report` | Participant reports → triage → assignment → public updates → timeline (`report_events`) |
| `help` | Help requests with precise location, wiped 24 h after resolution |
| `alert` | Official alerts (public topic), expiry |
| `team` | Teams, members, interventions, "my assignments" |
| `ai` | `AiService` orchestrates; `ClaudeEngine` / `RuleBasedEngine` implement the same `AiEngine` interface; `ai_insights` persistence |
| `notification` | Per-user notifications, also pushed to `/user/queue/notifications` |
| `realtime` | STOMP broker config, CONNECT-frame JWT auth, subscription authorization, `RealtimePublisher` |
| `dashboard` | Overview KPIs and analytics aggregates |
| `files` | Image upload (magic-byte check, re-encode, EXIF stripped), stored in PostgreSQL |
| `lostfound`, `feedback` | Lost & found with AI-assisted matching; post-event feedback |
| `lineup` | Stages and sets, delays (optionally cascading), cancel/restore, festival notice, favourites; pushes `lineup.updated`, `lineup.removed`, `festival.notice` |
| `squad` | Friend codes, requests, location sharing windows (ghost mode), throttled positions fanned out only to accepted friends, meeting points |
| `safety` | Zone and walkway closures (path up to 60 points), evacuation start/end; pushes `closure.*` and `evacuation` to every phone |
| `admin` | Account list/search, role change, password reset (one-time temporary password), disable/enable, create staff, audit log query |
| `demo` | Seeder, one-tap accounts, reset and surge endpoints (disabled with `SAFEWAVE_DEMO=false`) |
| `common` | Errors (RFC 9457 problem+json), audit log, priority, geo helpers |

## Data model (Flyway `V1__schema.sql`)

`festivals` → `zones`, `venues`, `crowd_metrics`, `teams` → `team_members`
`users` (role: PARTICIPANT, STAFF, MANAGER, ADMIN; organizer festival membership) → `refresh_tokens` (hashed, family id)
`reports` → `report_events` (timeline), `interventions`
`help_requests`, `alerts`, `ai_insights`, `notifications`, `feedback`, `lost_found_items`, `stored_files`, `audit_events`

Every operational record carries `festival_id`. `AccessService` checks, on every request, that the caller organizes *that* festival. A manager from festival A gets 403 on festival B's data.

## Real-time

STOMP over WebSocket at `/ws`. The JWT goes in the CONNECT frame, never in the URL. Subscriptions are authorized:

| Destination | Who may subscribe | Events |
|---|---|---|
| `/topic/festival.{id}.public` | any authenticated user | `alert.published`, `alert.expired`, `crowd.updated`, `lineup.updated`, `lineup.removed`, `festival.notice`, `closure.created`, `closure.ended`, `evacuation` |
| `/topic/festival.{id}.ops` | management of festival `{id}` (admins, managers, Command Center) | everything below |
| `/topic/festival.{id}.ops.{TEAM}` | staff of that team (`MEDICAL`, `SECURITY`, `OPERATIONS`, `INFO`) | only that team's `report.*` / `help.*` (by category, requested and assigned team), `lostfound.*` (Info, Security), crowd-risk `insight.*` (Security, Operations), plus shared events: `alert.*`, `team.*`, `intervention.updated`, line-up, closures, evacuation, `demo.reset` |
| `/user/queue/notifications` | that user only | `notification`, `squad.location`, `squad.changed` |

Role scoping lives in `security/OpsScope` (computed by `AccessService.scope` from the role and the team memberships on that festival). The same rules filter REST lists and details (out-of-scope items answer 404), protected photos, dashboard KPIs and analytics, and decide which team topics an event is published to (`RealtimePublisher.toOps(festival, type, data, teams)`). Control reads `GET /api/ops/festivals/{id}/scope` only to adapt the menu.

The **festival review** (`debrief/DebriefService`) aggregates the whole festival into `ai/DebriefData` (counts, per-zone and per-hour stats, team workload, anonymous feedback, sanitized report samples) and runs `AiEngine.debrief` on a virtual thread; Control polls `GET /api/ops/festivals/{id}/debrief` and starts it with `POST` (management only, rate limited, audited).

Envelope: `{ "type": "report.created", "data": { … }, "at": "2026-12-12T10:15:00Z" }`. Clients use events to update signals in place; they reconnect automatically (refreshing the access token first) and re-subscribe; the UI shows a Live/Offline indicator.

## AI pipeline

```
report saved ─► AiService.triage()      ─► category, suggested priority, confidence, reasoning, engine
             ─► AiService.similar()     ─► reports in the same zone within 30 min (semantic or Jaccard)
             ─► attention rule          ─► ≥ 3 similar in 15 min, or ≥ 2 in a zone above 85 %, or any critical
                                       → ai_insight (ATTENTION) with evidence ids
crowd scan (30 s) ─► linear trend per zone   ─► ai_insight (CROWD_RISK) when a zone is ≥ 75 %, rising, and projected ≥ 90 %
on demand    ─► zone summary · alert draft · briefing · assistant (grounded in a live data snapshot)
```

- **Engine selection:** `ClaudeEngine` is active only when `ANTHROPIC_API_KEY` is set on the server. Any API failure, timeout or refusal falls back to `RuleBasedEngine` for that call, so the demo never breaks.
- **Human in the loop:** insights are *suggestions* with Acknowledge/Dismiss. Assignment and alert publishing are explicit human actions (and audited). The effective priority is `max(human, AI)`.
- **Transparency:** each output stores and displays `engine`, `confidence`, `reasoning` and `basedOn` (the report ids or metrics it used).
- **Prompt-injection hardening:** participant text is wrapped in `<report_text>` tags, and the system prompt tells the model to treat it strictly as data. Outputs are parsed into fixed enums and clamped, never executed.

## Frontend

Angular 22 workspace with three projects:

- `shared`: design tokens, API client (`HttpClient` + interceptor that attaches the in-memory access token and refreshes on 401), auth store, STOMP client, toasts, and the MapLibre GL festival map (zones, heatmap, routes, closures, friends) in a secondary entry point `@sw/shared/map`, which keeps MapLibre out of the main bundle (only pages that show a map load it).
- `mobile`: Ionic tabs (Home, Map, Velo AI, Me; Tasks for staff) and flows for report, help, emergency, lost & found and feedback.

### Navigation

- `tools/build_map_data.py` georeferences the public site plan to OpenStreetMap (frame angle −21.5°, 0.5 m per plan pixel) and traces the festival walkways into `shared/assets/maps/costinesti-walkways.json`: nodes `[lng, lat]` and edges, split at every crossing. The same lines are drawn in the 3D scene as paved paths (`road` tier `walk`).
- `tools/build_site.py` rebuilds the festival grounds from the official Nibiru 2026 plan (`tools/data/nibiru-2026-site.geojson`, the georeferenced features of the public 3D map): 3D structures into `costinesti-site.geojson` (one fill-extrusion layer), the 13 zones and 146 venues into the backend's `festival-costinesti.json`, and a new walkway graph (skeleton of the paved area, long edges split every 15 m, plus open-ground shortcuts stored as a third edge element = cost weight 1.25). It also writes `costinesti-scene.json` (local metres): ground polygons, merged prisms for every structure, and typed instances (trees, planets, domes, tents, cars, lamps, tables, beams, the ferris wheel). `shared/src/map/site-layer.ts` draws it as two MapLibre custom layers sharing one three.js renderer: textured ground below the crowd layers, lit objects above, with instanced meshes (about 40 draw calls); three.js is a lazy chunk loaded after the map appears, and the flat site plan stays as the fallback. On startup the backend hashes the zone/venue layout (`festivals.layout_version`) and, when it changed, applies it in place and rebuilds the demo state.
- `WalkRouter` (`shared/src/map/router.ts`) runs Dijkstra on the device. Edge cost = length × edge weight × a factor from the live crowd density of the zone the edge runs through (slower walking in dense zones; with "Avoid crowds", a penalty up to ×4 at 85 %+). It computes the plain shortest path and the calm one, and takes the calm one only if it actually avoids a busy zone for less than 300 extra metres. Start and destination snap to the nearest point on the network.
- The route is re-computed on every crowd update (every 5 s) and drawn by `FestivalScene.setRoute` as a lime ribbon with chevrons flowing towards the destination; the camera frames it above the directions sheet.

### Velo AI

- `POST /api/festivals/{id}/velo/chat` (signed-in users, rate-limited). The client sends the last messages and, optionally, its position; the server keeps no chat history.
- `VeloService` grounds the model in a compact text snapshot: zones with crowd estimates and trends, places with hours (and distance when the position is known) and active alerts. Places get short ids (`Z3`, `P12`); the model answers with JSON (`reply`, `navigateTo`, `open`) under a response schema, and the server maps ids back and drops anything unknown.
- `GeminiClient` calls `generateContent` with `x-goog-api-key` from `GEMINI_API_KEY`. If the configured model returns 404 it lists models and switches to the newest Flash model. Any failure falls back to the rule-based answers (English + Romanian keywords → nearest place by distance or by crowd).
- A deterministic safety layer runs after either engine: messages that look life-threatening always get "Call 112 now" first and Call 112 / Emergency actions.
- `control`: sidebar shell with route guards (`organizerGuard`) and a signal-based `OpsStore` fed by REST and realtime.

Zoneless change detection, signals everywhere, standalone components, strict templates. Charts are hand-built SVG: thin marks, a validated colour-blind-safe palette, a tooltip on every mark.

## Deployment

`Dockerfile` (multi-stage: Node build → Maven build → JRE 21 Alpine, non-root user, readiness healthcheck). It needs PostgreSQL plus `SAFEWAVE_JWT_SECRET`. The `prod` profile refuses to start without the secret. It runs as a single container on any PaaS (Render, Fly, Railway) or Kubernetes. The hosted demo runs it on **Render** (Docker web service + Render Postgres; `DATABASE_URL` in `postgresql://` form is converted at startup) with **SAFEWAVE Control on Vercel** as a static build: `/api/*` is rewritten to Render (same origin for the refresh cookie) and the WebSocket URL is injected into `<meta name="sw-realtime-url">` at build time. It scales vertically first. For horizontal scaling, swap the simple in-memory STOMP broker for a broker relay (RabbitMQ) and move the rate limiter to Redis. Both are configuration changes, not rewrites.
