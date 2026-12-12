package io.safewave.security;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;

@ConfigurationProperties("safewave.security")
public record SecurityProperties(
        String jwtSecret,
        String jwtIssuer,
        Duration accessTokenTtl,
        Duration refreshTokenTtl,
        boolean secureCookies,
        String allowedOrigins,
        int loginMaxFailures,
        Duration loginLockout
) {
    /**
     * Origins allowed for CORS and WebSocket handshakes besides same-origin. On Render the service's own public URL
     * ({@code RENDER_EXTERNAL_URL}) is added too, so the mobile app served from it (and the iOS shell pointing at it)
     * always passes the WebSocket origin check, even behind the proxy.
     */
    public List<String> allowedOriginList() {
        String all = (allowedOrigins == null ? "" : allowedOrigins) + "," + java.util.Objects.requireNonNullElse(System.getenv("RENDER_EXTERNAL_URL"), "");
        return Arrays.stream(all.split(",")).map(String::trim).map(s -> s.replaceAll("/+$", "")).filter(s -> !s.isEmpty()).distinct().toList();
    }
}
