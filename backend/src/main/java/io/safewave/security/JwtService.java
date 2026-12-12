package io.safewave.security;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import io.safewave.user.Role;
import io.safewave.user.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

/** Issues and verifies short-lived HS256 access tokens. */
@Service
public class JwtService {
    private static final Logger log = LoggerFactory.getLogger(JwtService.class);

    private final SecurityProperties props;
    private final JwtEncoder encoder;
    private final JwtDecoder decoder;

    public JwtService(SecurityProperties props, Environment env) {
        this.props = props;
        SecretKey key = new SecretKeySpec(resolveSecret(props, env), "HmacSHA256");
        this.encoder = new NimbusJwtEncoder(new ImmutableSecret<>(key));
        NimbusJwtDecoder nimbus = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
        OAuth2TokenValidator<Jwt> validators = new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(props.jwtIssuer()),
                jwt -> "access".equals(jwt.getClaimAsString("typ"))
                        ? OAuth2TokenValidatorResult.success()
                        : OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "Not an access token", null)));
        nimbus.setJwtValidator(validators);
        this.decoder = nimbus;
    }

    private static byte[] resolveSecret(SecurityProperties props, Environment env) {
        if (props.jwtSecret() != null && !props.jwtSecret().isBlank()) {
            byte[] secret = Base64.getDecoder().decode(props.jwtSecret().trim());
            if (secret.length < 32) throw new IllegalStateException("SAFEWAVE_JWT_SECRET must decode to at least 32 bytes");
            return secret;
        }
        if (env.acceptsProfiles(Profiles.of("prod"))) {
            throw new IllegalStateException("SAFEWAVE_JWT_SECRET is required in production");
        }
        log.warn("No SAFEWAVE_JWT_SECRET configured: using an ephemeral random key (sessions reset on restart)");
        byte[] random = new byte[48];
        new SecureRandom().nextBytes(random);
        return random;
    }

    public String issueAccessToken(User user) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(props.jwtIssuer())
                .subject(user.getId().toString())
                .id(UUID.randomUUID().toString())
                .issuedAt(now)
                .expiresAt(now.plus(props.accessTokenTtl()))
                .claim("typ", "access")
                .claim("role", user.getRole().name())
                .claim("name", user.getDisplayName())
                .build();
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    public long accessTokenTtlSeconds() {
        return props.accessTokenTtl().toSeconds();
    }

    public JwtDecoder decoder() {
        return decoder;
    }

    /** Verifies a raw token (used for WebSocket CONNECT frames). */
    public AuthUser verify(String token) {
        Jwt jwt = decoder.decode(token);
        return toAuthUser(jwt);
    }

    public static AuthUser toAuthUser(Jwt jwt) {
        return new AuthUser(UUID.fromString(jwt.getSubject()), Role.valueOf(jwt.getClaimAsString("role")), jwt.getClaimAsString("name"));
    }
}
