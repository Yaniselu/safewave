# Publishing the mobile app on the App Store

The mobile app (`frontend/projects/mobile`) is an Angular + Ionic web app. Apple does not accept a
plain website, so it has to be wrapped in a native shell. The app is already prepared for that;
this is what is done and what is still needed.

## Already in the app

| Apple requirement | Where |
|---|---|
| Sign in with Apple offered next to Google, same size and prominence (guideline 4.8) | `mobile/src/app/ui/social-login.component.ts` |
| Account deletion inside the app (5.1.1(v)) | Me → Delete account → `DELETE /api/me` |
| Privacy policy and terms reachable in the app and before sign-up (5.1.1) | `mobile/public/legal/privacy.html`, `terms.html` |
| Location only on user action, with a clear reason; precise location deleted 24 h after a help request is resolved | `LocationService`, `PrivacyJobs` |
| Not presented as an emergency service; 112 shown on every help screen | welcome, help, emergency pages |
| Safe areas (notch, home indicator), dark status bar | `viewport-fit=cover`, `env(safe-area-inset-*)`, iOS meta tags |
| Demo login for App Review | "Try the demo as Ana" on the welcome screen (keep `SAFEWAVE_DEMO=true` on the review server, or give Apple a test account) |

## Still to do before submitting

1. **Native shell (Capacitor).** Done: `frontend/ios` (Capacitor 8, Swift Package Manager) with the
   app icon, launch screen and the Info.plist usage strings. See [IOS.md](IOS.md) to run it.
   For the store, point it at the HTTPS server (`SAFEWAVE_SERVER_URL=https://… npm run ios:sync`) or
   bundle the web app and call the API by absolute URL; add `@capacitor/geolocation` and
   `@capacitor/haptics` for native location and haptics.
2. **Real Apple / Google sign-in.** Add a native plugin (for example `@capacitor-community/apple-sign-in` and
   `@codetrix-studio/capacitor-google-auth`) and expose it to the web app as:
   ```ts
   window.SafeWaveNative = {
     signIn: async (provider) => ({ idToken: '<ID token from the plugin>', displayName: '<optional>' }),
   };
   ```
   On the server set `SAFEWAVE_APPLE_CLIENT_IDS` (the iOS bundle id / Services ID) and
   `SAFEWAVE_GOOGLE_CLIENT_IDS` (the iOS and web OAuth client ids). The server verifies every token
   with Apple's and Google's public keys (`SocialLoginService`).
   **Until this is done the two buttons only show "not available yet". Apple rejects apps with
   buttons that don't work (guideline 2.1), so finish this step or hide the buttons before submitting.**
3. **Info.plist usage strings** (already in `frontend/ios/App/App/Info.plist`; adjust the wording if needed):
   - `NSLocationWhenInUseUsageDescription`: "SAFEWAVE uses your location only when you ask for help or tap 'locate me', so staff can find you."
   - `NSCameraUsageDescription` / `NSPhotoLibraryUsageDescription`: "Add a photo to a report or to your profile."
4. **App icon and launch screen** (1024×1024 icon, no transparency).
5. **Privacy nutrition label** in App Store Connect: Contact info (name, e-mail), User content (photos,
   reports), Precise location (only when shared, not used for tracking), Identifiers (user id). No tracking.
6. **Fill in the operator name and contact** in `privacy.html` and `terms.html` (marked in yellow).
7. **Push notifications** (optional): today notifications arrive while the app is open (WebSocket).
   For background alerts add `@capacitor/push-notifications` and APNs.
8. **Password reset.** "Forgot Password?" on the login screen only shows a note (ask at an Info point),
   because the server can't send email yet. Add a reset-by-email flow (mail sender plus a one-time
   link) before launch, or reviewers may treat it as an unfinished feature.

The sign-in buttons are titled "Sign in with Apple" / "Sign up with Apple" (titles Apple allows;
"Login with Apple ID" is not) and use the white style both Apple and Google ask for on dark backgrounds.
