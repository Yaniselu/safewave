package io.safewave.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.security.web.header.writers.StaticHeadersWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;

/**
 * Stateless API security.
 * <ul>
 *   <li>Access tokens: short-lived JWT in the Authorization header (never in cookies), so classic CSRF does not apply.</li>
 *   <li>Refresh tokens: HttpOnly + SameSite=Strict cookie scoped to /api/auth, and those endpoints additionally
 *       require a custom header that cross-site requests cannot send without a (denied) CORS preflight.</li>
 *   <li>Organizer API under /api/ops requires an organizer role; festival scope is checked per request in services.</li>
 * </ul>
 */
@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    static final String CSP = String.join("; ",
            "default-src 'self'",
            "script-src 'self'",
            // Angular/Ionic components set inline styles at runtime.
            "style-src 'self' 'unsafe-inline'",
            // The basemap is bundled with the app, so no third-party tile hosts are needed.
            "img-src 'self' data: blob:",
            "font-src 'self' data:",
            "connect-src 'self'",
            // MapLibre runs its tile workers from blob: URLs.
            "worker-src 'self' blob:",
            "child-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'");

    /**
     * Sent only on HTTPS requests (including behind a TLS-terminating proxy, via forwarded headers).
     * On plain http://localhost, WebKit (Safari, and the WKWebView inside the iOS shell) upgrades every
     * script and stylesheet to https://localhost and the page loads blank, so local runs must not send it.
     */
    static final String CSP_HTTPS = CSP + "; upgrade-insecure-requests";

    @Bean
    SecurityFilterChain api(HttpSecurity http, JwtService jwtService, RateLimiter rateLimiter, SecurityProperties props) throws Exception {
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(jwt -> List.of(new SimpleGrantedAuthority("ROLE_" + jwt.getClaimAsString("role"))));

        http
                .csrf(csrf -> csrf.disable())
                .cors(cors -> cors.configurationSource(corsSource(props)))
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .formLogin(f -> f.disable())
                .httpBasic(b -> b.disable())
                .logout(l -> l.disable())
                .requestCache(c -> c.disable())
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/auth/register", "/api/auth/login", "/api/auth/refresh",
                                "/api/auth/logout", "/api/auth/demo", "/api/auth/demo-login", "/api/auth/providers", "/api/auth/oauth/*").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/festivals").permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                        // Authenticated at the STOMP CONNECT frame (see StompAuthInterceptor).
                        .requestMatchers("/ws", "/ws/**").permitAll()
                        .requestMatchers("/api/ops/**").hasAnyRole("STAFF", "MANAGER", "ADMIN")
                        .requestMatchers("/api/**", "/actuator/**").authenticated()
                        // Static single-page apps.
                        .anyRequest().permitAll())
                .oauth2ResourceServer(o -> o
                        .jwt(j -> j.decoder(jwtService.decoder()).jwtAuthenticationConverter(converter))
                        .authenticationEntryPoint(ProblemResponses::unauthorized)
                        .accessDeniedHandler(ProblemResponses::forbidden))
                .exceptionHandling(e -> e
                        .authenticationEntryPoint(ProblemResponses::unauthorized)
                        .accessDeniedHandler(ProblemResponses::forbidden))
                .headers(h -> h
                        .addHeaderWriter((request, response) -> response.setHeader("Content-Security-Policy",
                                request.isSecure() ? CSP_HTTPS : CSP))
                        .frameOptions(f -> f.deny())
                        .referrerPolicy(r -> r.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
                        .httpStrictTransportSecurity(hsts -> hsts.includeSubDomains(true).maxAgeInSeconds(31536000))
                        .addHeaderWriter(new StaticHeadersWriter("Permissions-Policy",
                                "geolocation=(self), camera=(self), microphone=(), payment=(), usb=()"))
                        .addHeaderWriter(new StaticHeadersWriter("Cross-Origin-Opener-Policy", "same-origin")))
                .addFilterBefore(new RateLimitFilter(rateLimiter, jwtService), BearerTokenAuthenticationFilter.class);
        return http.build();
    }

    /** Same-origin by default. Extra origins (e.g. a native Capacitor shell) must be listed explicitly. */
    private CorsConfigurationSource corsSource(SecurityProperties props) {
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        List<String> origins = props.allowedOriginList();
        if (!origins.isEmpty()) {
            CorsConfiguration cfg = new CorsConfiguration();
            cfg.setAllowedOrigins(origins);
            cfg.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE"));
            cfg.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-SafeWave-Client"));
            cfg.setAllowCredentials(true);
            cfg.setMaxAge(3600L);
            source.registerCorsConfiguration("/api/**", cfg);
        }
        return source;
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }
}
