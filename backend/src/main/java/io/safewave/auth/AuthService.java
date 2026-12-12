package io.safewave.auth;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.security.JwtService;
import io.safewave.security.SecurityProperties;
import io.safewave.team.TeamMemberRepository;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
public class AuthService {
    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository users;
    private final RefreshTokenRepository tokens;
    private final TeamMemberRepository members;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final SecurityProperties props;
    private final AuditService audit;
    /** Compared against when the email is unknown, so timing does not reveal which accounts exist. */
    private final String dummyHash;

    public AuthService(UserRepository users, RefreshTokenRepository tokens, TeamMemberRepository members,
                       PasswordEncoder encoder, JwtService jwt, SecurityProperties props, AuditService audit) {
        this.users = users;
        this.tokens = tokens;
        this.members = members;
        this.encoder = encoder;
        this.jwt = jwt;
        this.props = props;
        this.audit = audit;
        this.dummyHash = encoder.encode("dummy-password-for-timing");
    }

    public record Session(AuthDtos.AuthResponse response, String refreshToken) {}

    @Transactional
    public Session register(AuthDtos.RegisterRequest req, ClientApp app) {
        if (app != ClientApp.MOBILE) throw ApiException.forbidden();
        String email = normalizeEmail(req.email());
        validatePassword(req.password(), email);
        if (users.existsByEmail(email)) {
            throw new ApiException(HttpStatus.CONFLICT, "email_taken", "An account with this email already exists");
        }
        User user = new User();
        user.setEmail(email);
        user.setPasswordHash(encoder.encode(req.password()));
        user.setDisplayName(Text.cleanLine(req.displayName()));
        user.setRole(Role.PARTICIPANT); // never taken from the request
        users.save(user);
        audit.record(user.getId(), "USER_REGISTERED", "user", user.getId(), null);
        return openSession(user, app, UUID.randomUUID());
    }

    @Transactional(noRollbackFor = ApiException.class)
    public Session login(AuthDtos.LoginRequest req, ClientApp app) {
        String email = normalizeEmail(req.email());
        User user = users.findByEmail(email).orElse(null);
        if (user == null) {
            encoder.matches(req.password(), dummyHash);
            throw invalidCredentials();
        }
        Instant now = Instant.now();
        if (user.getLockedUntil() != null && user.getLockedUntil().isAfter(now)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "account_locked",
                    "Too many failed attempts. Try again in a few minutes.");
        }
        if (!encoder.matches(req.password(), user.getPasswordHash())) {
            user.setFailedLogins(user.getFailedLogins() + 1);
            if (user.getFailedLogins() >= props.loginMaxFailures()) {
                user.setLockedUntil(now.plus(props.loginLockout()));
                user.setFailedLogins(0);
                audit.record(user.getId(), "ACCOUNT_LOCKED", "user", user.getId(), null);
            }
            throw invalidCredentials();
        }
        return completeLogin(user, app);
    }

    /** Signs in (or signs up) with an identity already verified by Apple or Google. Participants only. */
    @Transactional
    public Session socialLogin(SocialIdentity id, String displayName, ClientApp app) {
        if (app != ClientApp.MOBILE) throw ApiException.forbidden();
        User user = users.findByOauthProviderAndOauthSubject(id.provider(), id.subject()).orElse(null);
        if (user == null && id.email() != null && id.emailVerified()) {
            user = users.findByEmail(normalizeEmail(id.email())).filter(u -> u.getRole() == Role.PARTICIPANT).orElse(null);
            if (user != null) {
                user.setOauthProvider(id.provider());
                user.setOauthSubject(id.subject());
                audit.record(user.getId(), "USER_LINKED_" + id.provider(), "user", user.getId(), null);
            }
        }
        if (user == null) {
            String email = id.email() != null && id.emailVerified() ? normalizeEmail(id.email())
                    : id.provider().toLowerCase(Locale.ROOT) + "-" + Integer.toHexString(id.subject().hashCode()) + "@users.safewave.app";
            if (users.existsByEmail(email)) {
                throw new ApiException(HttpStatus.CONFLICT, "email_taken", "An account with this email already exists. Sign in with your password.");
            }
            String name = Text.cleanLine(displayName);
            if (name == null) name = id.email() != null ? id.email().split("@")[0] : "Festival guest";
            user = new User();
            user.setEmail(email);
            byte[] secret = new byte[32];
            RANDOM.nextBytes(secret);
            user.setPasswordHash(encoder.encode(Base64.getEncoder().encodeToString(secret))); // unusable: no password sign-in
            user.setDisplayName(Text.truncate(name, 80));
            user.setRole(Role.PARTICIPANT);
            user.setOauthProvider(id.provider());
            user.setOauthSubject(id.subject());
            users.save(user);
            audit.record(user.getId(), "USER_REGISTERED_" + id.provider(), "user", user.getId(), null);
        }
        return completeLogin(user, app);
    }

    public record SocialIdentity(String provider, String subject, String email, boolean emailVerified) {}

    /**
     * Deletes the caller's account and everything tied to it (reports, help requests, photos,
     * notifications, tickets are unlinked). Required by the App Store for apps with sign-up.
     */
    @Transactional
    public void deleteAccount(java.util.UUID userId, boolean demoMode) {
        User user = users.findById(userId).orElseThrow(() -> ApiException.notFound("Account"));
        if (user.getRole() == Role.ADMIN) {
            throw new ApiException(HttpStatus.CONFLICT, "admin_account", "Admin accounts are removed by another admin.");
        }
        if (demoMode && user.getEmail().endsWith("@demo.safewave.app")) {
            throw new ApiException(HttpStatus.CONFLICT, "demo_account", "Demo accounts can't be deleted. Create your own account to try this.");
        }
        audit.record(null, "USER_DELETED", "user", user.getId(), user.getRole().name());
        users.delete(user);
    }

    @Transactional
    public Session completeLogin(User user, ClientApp app) {
        if (user.isDisabled()) throw new ApiException(HttpStatus.FORBIDDEN, "account_disabled", "This account was disabled by an administrator");
        if (app == ClientApp.CONTROL && !user.getRole().isOrganizer()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "not_organizer", "This account does not have organizer access");
        }
        user.setFailedLogins(0);
        user.setLockedUntil(null);
        audit.record(user.getId(), "LOGIN", "user", user.getId(), app.name());
        return openSession(user, app, UUID.randomUUID());
    }

    /**
     * Rotates the refresh token. Presenting a token that was already rotated means it was
     * copied: the whole token family is revoked and the user must sign in again.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public Session refresh(String rawToken, ClientApp app) {
        if (rawToken == null || rawToken.isBlank()) throw sessionExpired();
        RefreshToken current = tokens.findByTokenHash(hash(rawToken)).orElseThrow(this::sessionExpired);
        Instant now = Instant.now();
        if (current.getRevokedAt() != null) {
            tokens.revokeFamily(current.getFamilyId(), now);
            audit.record(current.getUserId(), "REFRESH_TOKEN_REUSE", "user", current.getUserId(), "family revoked");
            throw sessionExpired();
        }
        if (current.getExpiresAt().isBefore(now) || !current.getClientApp().equals(app.name())) throw sessionExpired();
        User user = users.findById(current.getUserId()).orElseThrow(this::sessionExpired);
        if (user.isDisabled() || (app == ClientApp.CONTROL && !user.getRole().isOrganizer())) throw sessionExpired();

        Session next = openSession(user, app, current.getFamilyId());
        current.setRevokedAt(now);
        current.setReplacedBy(tokens.findByTokenHash(hash(next.refreshToken())).map(RefreshToken::getId).orElse(null));
        return next;
    }

    /** Changes the caller's password. Other sessions are signed out; this one keeps working until it expires. */
    @Transactional
    public void changePassword(UUID userId, String current, String next) {
        User user = users.findById(userId).orElseThrow(this::sessionExpired);
        if (!encoder.matches(current, user.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "wrong_password", "The current password is not correct");
        }
        if (next == null || next.length() < 10 || next.length() > 128) throw ApiException.badRequest("Password must be 10-128 characters");
        if (next.equals(current)) throw ApiException.badRequest("Choose a new password");
        user.setPasswordHash(encoder.encode(next));
        user.setUpdatedAt(Instant.now());
        tokens.revokeAllForUser(userId, Instant.now());
        audit.record(userId, "PASSWORD_CHANGED", "user", userId, null);
    }

    @Transactional
    public void logout(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) return;
        tokens.findByTokenHash(hash(rawToken)).ifPresent(t -> {
            tokens.revokeFamily(t.getFamilyId(), Instant.now());
            audit.record(t.getUserId(), "LOGOUT", "user", t.getUserId(), null);
        });
    }

    public AuthDtos.UserView view(User user) {
        List<UUID> festivals = user.getRole().isOrganizer() ? members.findFestivalIdsForUser(user.getId()) : List.of();
        String avatar = user.getAvatarFileId() == null ? null : "/api/files/" + user.getAvatarFileId();
        return new AuthDtos.UserView(user.getId(), user.getEmail(), user.getDisplayName(), user.getRole(), avatar,
                user.getSelectedFestivalId(), festivals);
    }

    private Session openSession(User user, ClientApp app, UUID familyId) {
        String raw = newRefreshToken();
        RefreshToken token = new RefreshToken();
        token.setUserId(user.getId());
        token.setFamilyId(familyId);
        token.setClientApp(app.name());
        token.setTokenHash(hash(raw));
        token.setExpiresAt(Instant.now().plus(props.refreshTokenTtl()));
        tokens.save(token);
        String access = jwt.issueAccessToken(user);
        return new Session(new AuthDtos.AuthResponse(access, jwt.accessTokenTtlSeconds(), view(user)), raw);
    }

    public static String normalizeEmail(String email) {
        return email == null ? null : email.trim().toLowerCase(Locale.ROOT);
    }

    private static void validatePassword(String password, String email) {
        if (password.isBlank() || password.chars().distinct().count() < 5) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "weak_password", "Choose a stronger password");
        }
        String local = email.substring(0, email.indexOf('@'));
        if (local.length() >= 4 && password.toLowerCase(Locale.ROOT).contains(local)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "weak_password", "Your password should not contain your email");
        }
    }

    private static String newRefreshToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private ApiException invalidCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "invalid_credentials", "Invalid email or password");
    }

    private ApiException sessionExpired() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "session_expired", "Your session has expired. Please sign in again.");
    }
}
