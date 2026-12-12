package io.safewave.auth;

import io.safewave.common.ApiException;
import org.springframework.http.HttpStatus;

/**
 * Which front-end is calling. Each app keeps its own refresh cookie so a participant
 * session and an organizer session can coexist in one browser.
 */
public enum ClientApp {
    MOBILE("sw_rt_mobile"), CONTROL("sw_rt_control");

    private final String cookieName;
    ClientApp(String cookieName) { this.cookieName = cookieName; }
    public String cookieName() { return cookieName; }

    /** The header is mandatory on cookie-authenticated endpoints: it doubles as CSRF protection. */
    public static ClientApp fromHeader(String header) {
        if (header == null) throw new ApiException(HttpStatus.BAD_REQUEST, "missing_client", "Missing client header");
        return switch (header.trim().toLowerCase()) {
            case "mobile" -> MOBILE;
            case "control" -> CONTROL;
            default -> throw new ApiException(HttpStatus.BAD_REQUEST, "missing_client", "Unknown client");
        };
    }
}
