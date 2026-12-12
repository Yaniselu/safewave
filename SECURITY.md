# Security

SAFEWAVE handles location data, health-adjacent help requests and the authority to broadcast alerts to a whole festival, so security is part of the design rather than an afterthought.

## Threat model (summary)

| Asset | Threat | Main controls |
|---|---|---|
| Organizer powers (assign, publish alerts) | Participant escalates privileges; staff from another festival | Role-based authorization in the filter chain and in services; festival-scoped `AccessService`; staff cannot publish alerts (403) |
| User sessions | Token theft via XSS; refresh-token theft or replay | Access token only in memory (15 min); refresh token in an HttpOnly, Secure, SameSite=Strict cookie, hashed in the DB, rotated on every use, **reuse revokes the whole family**; strict CSP |
| Accounts | Credential stuffing, brute force | BCrypt cost 12; lockout after 5 failures (5 min); token-bucket rate limits: 20/min per IP on `/api/auth/*` (plus 120/min per network); generic error messages |
| Participant privacy | Location leaks; photo metadata | Help-request coordinates visible only to the owner and that festival's organizers, wiped 24 h after resolution; uploaded photos re-encoded, EXIF/GPS stripped; files served only to their owner or that festival's organizers |
| Alert channel | Fake or malicious broadcast | Only MANAGER/ADMIN can publish; AI only *drafts*; every publish is audited |
| AI | Prompt injection via report text; AI acting on its own | Untrusted text wrapped and labelled as data; outputs parsed to enums and clamped; AI never assigns, dispatches, publishes or lowers priority |
| Secrets | API keys in frontend or repo | Claude called only from the backend; no keys in any frontend bundle; `.env` gitignored; `prod` refuses to start without `SAFEWAVE_JWT_SECRET` |
| Uploads | Malicious files, decompression bombs | Magic-byte JPEG/PNG check (the client content type is ignored), 5 MB cap, pixel-count guard, re-encode, `X-Content-Type-Options: nosniff` |
| Availability | Request floods, slow clients, huge bodies | Per signed-in user: burst 300, 600/min; anonymous per IP: burst 200, 400/min, plus 3,000/min per network; WebSocket handshakes 60/min per IP; JSON bodies capped at 256 KB (413); at most 160 requests in flight, the rest get `503 Retry-After` instead of piling up; Tomcat header cap 16 KB, 15 s connection timeout; DB pool waits at most 4 s |
| Real-time | Eavesdropping on the ops topic | JWT checked on STOMP CONNECT; every SUBSCRIBE authorized (ops topic: organizers of that festival only; user queue: owner only) |

## Controls in detail

**Authentication.** HS256 JWT signed with a server secret (≥ 32 bytes). Claims: subject, role, token type; issuer and expiry checked. Festival membership is looked up server-side on every request, never trusted from the token. The refresh cookie is scoped to `/api/auth` and selected per app by the `X-SafeWave-Client: mobile|control` header, so the two apps on one origin never share or overwrite each other's session. The custom header also forces a CORS preflight on cross-site requests, and together with SameSite=Strict this is why CSRF tokens are not needed. The API itself authenticates with bearer tokens, not cookies.

**Authorization.** `/api/ops/**` requires STAFF/MANAGER/ADMIN at the filter level. Inside the services, `AccessService` checks festival membership per resource, and participants can read only their own reports, help requests and files. Authorization is tested by `e2e/api-check.mjs`: participant → ops = 403; staff → publish alert or reset demo = 403; participant refused by the control app = 403; no token or a forged token = 401.

**HTTP hardening.**
- CSP: `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, plus `upgrade-insecure-requests` on HTTPS requests only (on plain `http://localhost`, Safari and the iOS WebView would upgrade every asset to `https://localhost` and load a blank page). No inline scripts (Angular critical-CSS inlining is disabled for this reason). `style-src` allows `'unsafe-inline'` because Angular/Ionic set inline styles at runtime; that is a style-only concession and cannot execute code.
- Other headers: HSTS (1 year), `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (geolocation/camera self only), `Cross-Origin-Opener-Policy: same-origin`.
- CORS is closed by default; extra origins must be listed explicitly.
- Errors use RFC 9457 `application/problem+json` with no stack traces. Actuator exposes health only.

**Validation.** Bean Validation on every DTO (lengths, enums, coordinate ranges); server-side checks repeat everything the UI validates.

**Location privacy (Squad).** Positions are sent only while the user has an active sharing window (1 h, 3 h or until 6 am; ghost mode stops it at once), only to friends who accepted, throttled on the device, and are never shown to organizers. Help-request locations remain the only precise location staff can see.

**Admin.** `/api/admin/**` is ADMIN-only and the Control routes are behind `adminGuard`. Password resets return a one-time temporary password shown once; every admin, line-up, safety and evacuation action is written to the audit log, which admins can filter and export as CSV. Evacuation needs typing EVACUATE to confirm.

**Hosted deployment.** Control on Vercel sends the same CSP and security headers (`frontend/vercel.json`), with `connect-src` limited to itself and the API host. The API on Render lists the Vercel origin in `SAFEWAVE_ALLOWED_ORIGINS` (CORS and WebSocket origin check). Secrets (`SAFEWAVE_JWT_SECRET`, `SAFEWAVE_ADMIN_PASSWORD`, `DATABASE_URL`, AI keys) live only in the Render environment, never in frontend code or the repo.

**Auditing.** Security-relevant actions (login failures, lockouts, token reuse, role and team changes, assignments, alert publishing, status changes) go to `audit_events`.

**Supply chain.** Lockfiles committed; CI runs `npm ci`; fonts and the MapLibre worker are self-hosted (no third-party script or CDN origins in the CSP).

## Not a replacement for emergency services

The Help Request feature routes to festival staff only. The app always shows 112 instructions and an Emergency screen; the backend never claims to contact emergency services.

## Production checklist

- Set `SAFEWAVE_JWT_SECRET` (`openssl rand -base64 48`) and a strong `DATABASE_PASSWORD`.
- Serve over HTTPS; leave `SAFEWAVE_SECURE_COOKIES` at its default `true`.
- Set `SAFEWAVE_DEMO=false` (disables demo accounts, reset and surge) and `SAFEWAVE_SIMULATOR=false` when real sensor data is connected.
- Set `ANTHROPIC_API_KEY` as a server environment secret if Claude is wanted.
- Set `GEMINI_API_KEY` as a server environment secret if Velo AI should use Gemini. It is sent only in the `x-goog-api-key` header from the backend, never in a URL, a log line or a response; the chat is rate-limited per user (6 messages burst, 12 per minute) and conversations are not stored.
- Behind a reverse proxy, make sure the client IP is forwarded correctly for rate limiting.

## Reporting a vulnerability

Please open a private security advisory on the GitHub repository instead of a public issue.
