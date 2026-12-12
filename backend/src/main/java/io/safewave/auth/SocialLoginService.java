package io.safewave.auth;

import io.safewave.common.ApiException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimNames;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;

import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Verifies Sign in with Apple / Google ID tokens against the providers' published keys
 * (signature, issuer, audience = our client id, expiry). A provider is off until its client
 * ids are configured; the app then explains that the button isn't available yet.
 */
@Service
public class SocialLoginService {
    public record SocialRequest(@NotBlank @Size(max = 4096) String idToken, @Size(max = 80) String displayName) {}
    public record Providers(boolean google, boolean apple) {}

    private record Provider(String name, String jwks, List<String> issuers) {}

    private static final Provider GOOGLE = new Provider("GOOGLE", "https://www.googleapis.com/oauth2/v3/certs",
            List.of("https://accounts.google.com", "accounts.google.com"));
    private static final Provider APPLE = new Provider("APPLE", "https://appleid.apple.com/auth/keys", List.of("https://appleid.apple.com"));

    private final OAuthProperties props;
    private final Map<String, NimbusJwtDecoder> decoders = new ConcurrentHashMap<>();

    public SocialLoginService(OAuthProperties props) { this.props = props; }

    public Providers providers() {
        return new Providers(!props.ids(props.googleClientIds()).isEmpty(), !props.ids(props.appleClientIds()).isEmpty());
    }

    public AuthService.SocialIdentity verify(String providerName, String idToken) {
        Provider p = switch (providerName.toLowerCase(Locale.ROOT)) {
            case "google" -> GOOGLE;
            case "apple" -> APPLE;
            default -> throw ApiException.notFound("Sign-in provider");
        };
        List<String> audiences = props.ids(p == GOOGLE ? props.googleClientIds() : props.appleClientIds());
        if (audiences.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_IMPLEMENTED, "provider_not_configured",
                    "Sign in with " + (p == GOOGLE ? "Google" : "Apple") + " isn't set up on this server yet. Use your email for now.");
        }
        Jwt jwt;
        try {
            jwt = decoders.computeIfAbsent(p.name(), k -> decoder(p, audiences)).decode(idToken);
        } catch (JwtException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_identity", "We couldn't verify that sign-in. Please try again.");
        }
        Object verified = jwt.getClaims().get("email_verified");
        boolean emailVerified = Boolean.TRUE.equals(verified) || "true".equalsIgnoreCase(String.valueOf(verified));
        return new AuthService.SocialIdentity(p.name(), jwt.getSubject(), jwt.getClaimAsString("email"), emailVerified);
    }

    private static NimbusJwtDecoder decoder(Provider p, List<String> audiences) {
        NimbusJwtDecoder d = NimbusJwtDecoder.withJwkSetUri(p.jwks()).build();
        OAuth2TokenValidator<Jwt> issuer = new JwtClaimValidator<Object>(JwtClaimNames.ISS, iss -> iss != null && p.issuers().contains(iss.toString()));
        OAuth2TokenValidator<Jwt> audience = new JwtClaimValidator<Collection<String>>(JwtClaimNames.AUD,
                aud -> aud != null && aud.stream().anyMatch(audiences::contains));
        d.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefault(), issuer, audience));
        return d;
    }
}
