package io.safewave.auth;

import io.safewave.common.ApiException;
import io.safewave.demo.DemoProperties;
import io.safewave.demo.DemoAccounts;
import io.safewave.security.RateLimiter;
import io.safewave.security.SecurityProperties;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.util.List;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    static final String CLIENT_HEADER = "X-SafeWave-Client";

    private final AuthService auth;
    private final SecurityProperties props;
    private final RateLimiter limiter;
    private final DemoProperties demo;
    private final DemoAccounts demoAccounts;
    private final SocialLoginService social;

    public AuthController(AuthService auth, SecurityProperties props, RateLimiter limiter, DemoProperties demo, DemoAccounts demoAccounts,
                          SocialLoginService social) {
        this.social = social;
        this.auth = auth;
        this.props = props;
        this.limiter = limiter;
        this.demo = demo;
        this.demoAccounts = demoAccounts;
    }

    @PostMapping("/register")
    public ResponseEntity<AuthDtos.AuthResponse> register(@RequestHeader(value = CLIENT_HEADER, required = false) String client,
                                                          @Valid @RequestBody AuthDtos.RegisterRequest req) {
        ClientApp app = ClientApp.fromHeader(client);
        return withCookie(auth.register(req, app), app);
    }

    @PostMapping("/login")
    public ResponseEntity<AuthDtos.AuthResponse> login(@RequestHeader(value = CLIENT_HEADER, required = false) String client,
                                                       @Valid @RequestBody AuthDtos.LoginRequest req) {
        ClientApp app = ClientApp.fromHeader(client);
        limiter.require("login:" + AuthService.normalizeEmail(req.email()), 8, 8);
        return withCookie(auth.login(req, app), app);
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthDtos.AuthResponse> refresh(@RequestHeader(value = CLIENT_HEADER, required = false) String client,
                                                         HttpServletRequest request) {
        ClientApp app = ClientApp.fromHeader(client);
        try {
            return withCookie(auth.refresh(readCookie(request, app), app), app);
        } catch (ApiException e) {
            return ResponseEntity.status(e.status())
                    .header(HttpHeaders.SET_COOKIE, clearCookie(app).toString())
                    .build();
        }
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@RequestHeader(value = CLIENT_HEADER, required = false) String client,
                                       HttpServletRequest request) {
        ClientApp app = ClientApp.fromHeader(client);
        auth.logout(readCookie(request, app));
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, clearCookie(app).toString()).build();
    }

    /** Lists one-tap demo accounts. Disabled entirely when demo mode is off. */
    @GetMapping("/demo")
    public List<AuthDtos.DemoAccount> demoAccounts() {
        if (!demo.enabled()) return List.of();
        return demoAccounts.publicAccounts();
    }

    @PostMapping("/demo-login")
    public ResponseEntity<AuthDtos.AuthResponse> demoLogin(@RequestHeader(value = CLIENT_HEADER, required = false) String client,
                                                           @Valid @RequestBody AuthDtos.DemoLoginRequest req) {
        if (!demo.enabled()) throw ApiException.notFound("Demo mode");
        ClientApp app = ClientApp.fromHeader(client);
        var user = demoAccounts.resolve(req.account()).orElseThrow(() -> ApiException.notFound("Demo account"));
        return withCookie(auth.completeLogin(user, app), app);
    }

    /** Sign in with Apple / Google: the app sends the provider's ID token, verified here. */
    @PostMapping("/oauth/{provider}")
    public ResponseEntity<AuthDtos.AuthResponse> social(@RequestHeader(value = CLIENT_HEADER, required = false) String client,
                                                        @PathVariable String provider, @Valid @RequestBody SocialLoginService.SocialRequest req) {
        ClientApp app = ClientApp.fromHeader(client);
        limiter.require("oauth:" + provider, 30, 30);
        AuthService.SocialIdentity id = social.verify(provider, req.idToken());
        return withCookie(auth.socialLogin(id, req.displayName(), app), app);
    }

    /** Which sign-in providers this server accepts, so the app can label the buttons honestly. */
    @GetMapping("/providers")
    public SocialLoginService.Providers providers() { return social.providers(); }

    private ResponseEntity<AuthDtos.AuthResponse> withCookie(AuthService.Session session, ClientApp app) {
        ResponseCookie cookie = ResponseCookie.from(app.cookieName(), session.refreshToken())
                .httpOnly(true)
                .secure(props.secureCookies())
                .sameSite("Strict")
                .path("/api/auth")
                .maxAge(props.refreshTokenTtl())
                .build();
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(session.response());
    }

    private ResponseCookie clearCookie(ClientApp app) {
        return ResponseCookie.from(app.cookieName(), "")
                .httpOnly(true).secure(props.secureCookies()).sameSite("Strict").path("/api/auth").maxAge(Duration.ZERO).build();
    }

    private static String readCookie(HttpServletRequest request, ClientApp app) {
        if (request.getCookies() == null) return null;
        for (Cookie c : request.getCookies()) {
            if (c.getName().equals(app.cookieName())) return c.getValue();
        }
        return null;
    }
}
