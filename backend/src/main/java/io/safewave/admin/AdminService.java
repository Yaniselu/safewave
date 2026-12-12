package io.safewave.admin;

import io.safewave.auth.AuthService;
import io.safewave.auth.RefreshTokenRepository;
import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.team.TeamService;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Account administration (admins only): every account, roles, disabling, password resets and the
 * audit trail. Temporary passwords are shown once to the admin and only their hash is stored.
 */
@Service
public class AdminService {
    private final UserRepository users;
    private final RefreshTokenRepository tokens;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final RateLimiter limiter;
    private final JdbcTemplate jdbc;

    public AdminService(UserRepository users, RefreshTokenRepository tokens, PasswordEncoder encoder, AuditService audit,
                        RateLimiter limiter, JdbcTemplate jdbc) {
        this.users = users;
        this.tokens = tokens;
        this.encoder = encoder;
        this.audit = audit;
        this.limiter = limiter;
        this.jdbc = jdbc;
    }

    public record AccountView(UUID id, String email, String name, Role role, boolean disabled, Instant createdAt, Instant lastLogin, List<String> teams) {}
    public record AccountList(List<AccountView> accounts, long participants, long organizers) {}
    public record CreateRequest(@NotBlank @Email @Size(max = 254) String email, @NotBlank @Size(min = 2, max = 80) String name, @NotNull Role role) {}
    public record UpdateRequest(Role role, Boolean disabled, @Size(min = 2, max = 80) String name) {}
    public record Credentials(AccountView account, String temporaryPassword) {}
    public record AuditView(long id, Instant at, String actor, String action, String entityType, UUID entityId, String detail) {}

    @Transactional(readOnly = true)
    public AccountList list(AuthUser admin, String query, Role role) {
        requireAdmin(admin);
        StringBuilder sql = new StringBuilder("""
                SELECT u.id, u.email, u.display_name, r.name AS role, u.disabled, u.created_at,
                  (SELECT max(created_at) FROM audit_events a WHERE a.actor_id = u.id AND a.action = 'LOGIN') AS last_login,
                  (SELECT string_agg(DISTINCT t.name, ', ') FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = u.id) AS teams
                FROM users u JOIN roles r ON r.id = u.role_id WHERE 1 = 1""");
        List<Object> args = new ArrayList<>();
        if (query != null && !query.isBlank()) {
            sql.append(" AND (lower(u.email) LIKE ? OR lower(u.display_name) LIKE ?)");
            String q = "%" + query.trim().toLowerCase(Locale.ROOT).replace("%", "").replace("_", "") + "%";
            args.add(q);
            args.add(q);
        }
        if (role != null) {
            sql.append(" AND r.name = ?");
            args.add(role.name());
        }
        sql.append(" ORDER BY u.role_id DESC, u.display_name LIMIT 200");
        List<AccountView> accounts = jdbc.query(sql.toString(), (rs, i) -> new AccountView(rs.getObject("id", UUID.class), rs.getString("email"),
                rs.getString("display_name"), Role.valueOf(rs.getString("role")), rs.getBoolean("disabled"), instant(rs.getTimestamp("created_at")),
                instant(rs.getTimestamp("last_login")), rs.getString("teams") == null ? List.of() : List.of(rs.getString("teams").split(", "))),
                args.toArray());
        Long participants = jdbc.queryForObject("SELECT count(*) FROM users WHERE role_id = 1", Long.class);
        Long organizers = jdbc.queryForObject("SELECT count(*) FROM users WHERE role_id > 1", Long.class);
        return new AccountList(accounts, participants == null ? 0 : participants, organizers == null ? 0 : organizers);
    }

    @Transactional
    public Credentials create(AuthUser admin, CreateRequest req) {
        requireAdmin(admin);
        limiter.require("admin-create:" + admin.id(), 20, 30);
        String email = AuthService.normalizeEmail(req.email());
        if (users.findByEmail(email).isPresent()) throw ApiException.conflict("An account with this email already exists");
        String name = Text.cleanLine(req.name());
        if (name == null) throw ApiException.badRequest("Name is required");
        String temp = TeamService.temporaryPassword();
        User u = new User();
        u.setEmail(email);
        u.setDisplayName(name);
        u.setRole(req.role());
        u.setPasswordHash(encoder.encode(temp));
        users.save(u);
        audit.record(admin.id(), "admin.create_account", "user", u.getId(), email + " as " + req.role());
        return new Credentials(view(u), temp);
    }

    @Transactional
    public AccountView update(AuthUser admin, UUID id, UpdateRequest req) {
        requireAdmin(admin);
        User u = users.findById(id).orElseThrow(() -> ApiException.notFound("Account"));
        boolean self = u.getId().equals(admin.id());
        if (req.role() != null && req.role() != u.getRole()) {
            if (self) throw ApiException.badRequest("You cannot change your own role");
            audit.record(admin.id(), "admin.change_role", "user", u.getId(), u.getRole() + " -> " + req.role());
            u.setRole(req.role());
            tokens.revokeAllForUser(u.getId(), Instant.now());
        }
        if (req.disabled() != null && req.disabled() != u.isDisabled()) {
            if (self) throw ApiException.badRequest("You cannot disable your own account");
            u.setDisabled(req.disabled());
            if (req.disabled()) {
                tokens.revokeAllForUser(u.getId(), Instant.now());
                jdbc.update("DELETE FROM location_shares WHERE user_id = ?", u.getId());
            }
            audit.record(admin.id(), req.disabled() ? "admin.disable" : "admin.enable", "user", u.getId(), u.getEmail());
        }
        if (req.name() != null) {
            String name = Text.cleanLine(req.name());
            if (name == null) throw ApiException.badRequest("Name is required");
            u.setDisplayName(name);
        }
        u.setUpdatedAt(Instant.now());
        return view(u);
    }

    /** New temporary password, shown once. Every session of that account is signed out. */
    @Transactional
    public Credentials resetPassword(AuthUser admin, UUID id) {
        requireAdmin(admin);
        limiter.require("admin-reset:" + admin.id(), 10, 20);
        User u = users.findById(id).orElseThrow(() -> ApiException.notFound("Account"));
        String temp = TeamService.temporaryPassword();
        u.setPasswordHash(encoder.encode(temp));
        u.setFailedLogins(0);
        u.setLockedUntil(null);
        u.setUpdatedAt(Instant.now());
        tokens.revokeAllForUser(u.getId(), Instant.now());
        audit.record(admin.id(), "admin.reset_password", "user", u.getId(), u.getEmail());
        return new Credentials(view(u), temp);
    }

    @Transactional(readOnly = true)
    public List<AuditView> audit(AuthUser admin, int limit, String action) {
        requireAdmin(admin);
        int n = Math.max(1, Math.min(limit, 500));
        String filter = action == null || action.isBlank() ? null : action.trim().toLowerCase(Locale.ROOT).replace("%", "") + "%";
        return jdbc.query("""
                SELECT a.id, a.created_at, coalesce(u.display_name, 'system') AS actor, a.action, a.entity_type, a.entity_id, a.detail
                FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
                WHERE (?::text IS NULL OR lower(a.action) LIKE ?) ORDER BY a.id DESC LIMIT ?""",
                (rs, i) -> new AuditView(rs.getLong("id"), instant(rs.getTimestamp("created_at")), rs.getString("actor"), rs.getString("action"),
                        rs.getString("entity_type"), rs.getObject("entity_id", UUID.class), rs.getString("detail")), filter, filter, n);
    }

    private AccountView view(User u) {
        return new AccountView(u.getId(), u.getEmail(), u.getDisplayName(), u.getRole(), u.isDisabled(), u.getCreatedAt(), null, List.of());
    }

    private static void requireAdmin(AuthUser user) {
        if (!user.isAdmin()) throw ApiException.forbidden();
    }

    private static Instant instant(Timestamp t) { return t == null ? null : t.toInstant(); }
}
