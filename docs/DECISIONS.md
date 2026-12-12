# Technical decisions

Short records of what we chose, why, and what we gave up.

## 1. REST + JSON for commands and queries

**Chosen:** resource-oriented REST (`/api/festivals/{id}/reports`, `/api/ops/reports/{id}/assign`), JSON bodies, RFC 9457 problem+json errors.
**Why:** every client (browser, Ionic/Capacitor, curl, tests) speaks it natively. Each endpoint maps cleanly to one authorization rule, which matters more here than query flexibility. It is cacheable, easy to rate-limit per route and easy to audit. The jury, a future team or a city integration partner can read it without learning a new tool.
**Not chosen:** GraphQL. It is flexible, but per-field authorization and query-cost limits add attack surface and time without helping our access patterns, which are known screens. gRPC: poor browser support and no benefit at our scale.

## 2. WebSocket + STOMP for real time

**Chosen:** a STOMP topic per festival (`public`, `ops`) plus a per-user queue.
**Why:** the control room must see a report within about a second, and the participant must get the organizer's answer just as fast. Polling would be slower and heavier at festival scale. STOMP adds named destinations and per-subscription authorization on top of raw WebSocket, and Spring supports it first-class. It can later move to a RabbitMQ broker relay for horizontal scaling without changing clients.
**Not chosen:** SSE (one-way only, so a second channel would be needed for future acknowledgements); a third-party push service (keeps participant data in-house and needs no extra keys).

## 3. PostgreSQL

**Chosen:** PostgreSQL 16 with a Flyway-versioned schema.
**Why:** the data is relational and consistency matters: a report belongs to a festival and a zone, has a timeline, assignments and interventions. ACID transactions guarantee that "assigned + timeline event + notification" is all-or-nothing. Constraints and foreign keys enforce rules in the database too, not only in code. Mature tooling (backups, point-in-time recovery, row-level security if needed later) and native JSON and geo extensions (PostGIS) are available when we grow. Photos are stored in the database so the app is a single stateful dependency, which is simple to back up and deploy.
**Not chosen:** MongoDB (we would rebuild relations and transactions by hand); Firebase (vendor lock-in, harder to keep strict authorization server-side, and data leaves our control).

## 4. A modular monolith, not microservices

**Chosen:** one Spring Boot application with clear packages (`report`, `help`, `ai`, `realtime`…).
**Why:** one team and one event. A monolith is faster to build, test and run, has a single place for security rules, needs no network hops between services and has no distributed-transaction problems. The package boundaries let us extract a service later (the AI module is the natural first candidate) if load ever justifies it. The brief also explicitly asked to avoid over-engineering.

## 5. Spring Boot (Java 21)

**Why:** Spring Security gives battle-tested JWT resource-server support, method and URL authorization, headers and CSRF semantics. Spring has first-class WebSocket/STOMP, JPA and Flyway, and actuator health probes for deployment. Java 21 is an LTS release. There is an official Anthropic Java SDK.

## 6. Angular (+ Ionic for mobile)

**Why:** one framework and one shared library (`projects/shared`: design system, API client, auth, realtime, map) for both apps, so changes land once. Angular's strict templates and DI suit a security-sensitive app: built-in XSS sanitization, and `HttpClient` interceptors for token handling. Ionic gives native-feeling mobile UI (tabs, sheets, gestures) and can be wrapped with Capacitor into App Store / Play builds without a rewrite.
**Not chosen:** React Native or Flutter (two codebases or a second language for the dashboard).

## 7. MapLibre GL with a bundled OpenStreetMap basemap

**Why:** people must recognise the place at a glance, so the map is 1:1 with reality: real streets, buildings, beach and sea. MapLibre GL renders our own GeoJSON basemap (exported from OpenStreetMap, shipped with the app), so there is no tile server, no API key in the browser (a spec rule), no third-party origin (the CSP stays `'self'`, plus `blob:` for MapLibre's worker) and it works offline on a crowded festival network. Zones, heatmap, 3D buildings, stages and routes are MapLibre layers driven by feature state. MapLibre is open source and loaded only by pages that show a map.
**Not chosen:** Google Maps or Mapbox (keys in the frontend, usage billing, third-party origins in the CSP); remote vector tiles (a network dependency on site); a hand-built three.js scene (the previous version: pretty, but not 1:1 with the real streets, and people could not orient themselves); Leaflet (no WebGL, no 3D).

## 8. JWT access token + rotating refresh cookie

**Why:** a short-lived (15 min) access token kept in memory is immune to CSRF and limits damage if leaked. The HttpOnly refresh cookie is invisible to JavaScript, so XSS cannot steal a long-lived session. Rotation with reuse detection means a stolen refresh token stops working the first time either party uses it. A per-app cookie lets the mobile and control apps coexist on one origin.

## 9. AI design: advisory, transparent, with a fallback

**Why:** in safety operations a confident wrong answer is worse than no answer. So:
- AI **suggests** (category, priority, similar reports, insights, drafts) and humans **decide** (assign, publish, resolve).
- Priority can only go up (`max(human, AI)`), never down.
- Every output shows the engine, the confidence, the reasoning and the evidence ids.
- Claude when a key is configured; a deterministic rule engine otherwise or on any failure. The demo and the real event never depend on a third-party API being up.
- The key lives only in a server environment variable.

## 10. Simulated data, labelled

Crowd densities come from a simulator until real sensors (Wi-Fi/BLE counts, gate scanners, cameras) are connected. The simulator implements the same interface a real feed would use. Everything simulated carries a **SIMULATED** label in the UI, as the brief requires.
