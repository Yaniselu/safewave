# Pitch: 5 minutes (3 talk + 2 live demo)

## 0:00 to 0:30, the problem

> „La un festival cu 50.000 de oameni, primul care vede o problemă e un participant, nu organizatorul. Azi, informația aia ajunge la camera de control prin stații radio, telefoane și noroc. Când s-au adunat trei semnale, deja e târziu."

## 0:30 to 1:00, the solution

> „SAFEWAVE închide bucla: **participantul raportează, AI-ul corelează, omul decide, participantul vede rezolvarea**, totul live. Două aplicații, un backend: SAFEWAVE Mobile pentru participanți și SAFEWAVE Control pentru organizatori."

Show slide: phone + dashboard side by side.

## 1:00 to 3:00, live demo (two screens, logged in beforehand)

Prep: open `/control/` as **Elena (manager)** on the laptop and `/` as **Ana (participant)** on a phone or narrow window. In Control → Simulation, press **Reset demo** before going on stage.

1. **Mobile → Map.** „Harta live: verde liber, galben aglomerat, roșu foarte aglomerat. Main Stage e roșu." Tilt to show the 3D zones.
2. **Mobile → Report.** Crowded area · Main Stage · *"People pushing near the front barrier, very packed"* → Send.
3. **Control (no refresh).** The counter goes up live and a toast appears. „A ajuns în sub o secundă."
4. Open the incident. **AI triage:** Crowded area · HIGH · 90 % · keywords. „AI-ul spune de ce: cuvintele cheie și densitatea zonei." Point at **Related reports** and the insight *"Main Stage: 3 similar crowded area reports"*.
5. „AI-ul **nu trimite pe nimeni**. Decide omul." → **Assign** Medical team → write a public update → Send.
6. **Mobile.** The notification *"Your report is being handled"* appears live. „Bucla s-a închis."
7. (If time allows) **Overview → zone → Draft alert with AI** → show the phone preview, then **Assistant:** *"Which zone needs attention in the next 10 minutes?"*

## 3:00 to 4:00, why it is real

- Real AI: classification, duplicates, priority, insights, forecast, summaries, assistant. Claude when a key is configured; a transparent rule engine as the fallback, so it never goes down.
- **Production-grade security:** short in-memory tokens, a rotating HttpOnly refresh token with reuse detection, strict CSP, rate limiting, lockout, festival-scoped authorization, EXIF stripped, keys only on the server. 22 automated authorization checks in CI.
- Spring Boot + PostgreSQL + WebSocket, Angular + Ionic, Docker, CI. Simulated data is clearly labelled.
- Not a replacement for 112; the Emergency screen is always available.

## 4:00 to 4:30, impact and business

> „Incidente detectate mai devreme, timp de răspuns mai mic, dovezi complete pentru autorități și asiguratori. Licență per festival pentru organizatori; aplicația participanților e gratuită și white-label. Următorul pas: un pilot cu un festival românesc în 2027 și integrare cu senzorii de la porți."

## 4:30 to 5:00, close

> „SAFEWAVE: oamenii văd primii, AI-ul leagă punctele, organizatorii decid mai repede. Mulțumim!"

## Backup plan

- No Wi-Fi: everything runs on `localhost:8080` from the laptop (`docker compose up`); the AI falls back to the rule engine automatically.
- If something misbehaves: Control → Simulation → **Reset demo** (about 2 s), or run `e2e/demo-flow.mjs`, which performs the whole flow and saves screenshots.
- Screenshots in `docs/screenshots/`.
