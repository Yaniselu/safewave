package io.safewave.squad;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.Festival;
import io.safewave.festival.FestivalService;
import io.safewave.notification.NotificationKind;
import io.safewave.notification.NotificationService;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Squad: friends find each other at the festival.
 * <ul>
 *   <li>Friendships are mutual and start from a personal friend code (or its QR).</li>
 *   <li>Location sharing is opt-in and always time-limited; "ghost mode" stops it at once.</li>
 *   <li>Only the latest position is stored, never a history, and it is deleted when sharing ends.</li>
 *   <li>Positions go only to accepted friends. Organizers never see them.</li>
 * </ul>
 */
@Service
public class SquadService {
    /** No 0/O/1/I/L, so codes read well aloud and on screen. */
    private static final char[] CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789".toCharArray();
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate jdbc;
    private final UserRepository users;
    private final FestivalService festivals;
    private final NotificationService notifications;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final AuditService audit;

    public SquadService(JdbcTemplate jdbc, UserRepository users, FestivalService festivals, NotificationService notifications,
                        RealtimePublisher realtime, RateLimiter limiter, AuditService audit) {
        this.jdbc = jdbc;
        this.users = users;
        this.festivals = festivals;
        this.notifications = notifications;
        this.realtime = realtime;
        this.limiter = limiter;
        this.audit = audit;
    }

    public record Position(double lat, double lng, Float accuracy, Float heading, boolean simulated, Instant updatedAt) {}
    public record Friend(UUID userId, String name, String avatarUrl, Instant since, boolean sharing, Position position) {}
    public record Request(UUID id, UUID userId, String name, Instant createdAt) {}
    public record Meetup(UUID id, UUID createdBy, String createdByName, String label, double lat, double lng, Instant meetAt, Instant expiresAt) {}
    public record Sharing(boolean active, Instant until) {}
    public record SquadView(String friendCode, Sharing sharing, List<Friend> friends, List<Request> incoming, List<Request> outgoing, List<Meetup> meetups) {}
    /** What friends receive over WebSocket when someone moves or stops sharing. */
    public record LocationEvent(UUID userId, String name, Position position) {}

    public record AddRequest(@NotBlank @Size(max = 12) String code) {}
    public record SharingRequest(@Min(0) @Max(1440) int minutes) {}
    public record LocationRequest(@DecimalMin("-90") @DecimalMax("90") double lat, @DecimalMin("-180") @DecimalMax("180") double lng,
                                  @PositiveOrZero @Max(5000) Float accuracy, @Min(0) @Max(360) Float heading, boolean simulated) {}
    public record MeetupRequest(@NotBlank @Size(max = 60) String label, @DecimalMin("-90") @DecimalMax("90") double lat,
                                @DecimalMin("-180") @DecimalMax("180") double lng, Instant meetAt) {}

    @Transactional
    public SquadView view(AuthUser me) {
        User user = users.findById(me.id()).orElseThrow(ApiException::forbidden);
        String code = ensureCode(user);
        Instant now = Instant.now();

        List<Friend> friends = jdbc.query("""
                SELECT u.id, u.display_name, u.avatar_file_id, f.accepted_at, s.sharing_until, s.lat, s.lng, s.accuracy_m, s.heading, s.simulated, s.updated_at
                FROM friendships f
                JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
                LEFT JOIN location_shares s ON s.user_id = u.id AND s.sharing_until > now()
                WHERE f.status = 'ACCEPTED' AND (f.requester_id = ? OR f.addressee_id = ?) AND NOT u.disabled
                ORDER BY u.display_name""", (rs, i) -> {
            boolean sharing = rs.getTimestamp("sharing_until") != null;
            Position pos = sharing && rs.getObject("lat") != null ? new Position(rs.getDouble("lat"), rs.getDouble("lng"),
                    (Float) rs.getObject("accuracy_m"), (Float) rs.getObject("heading"), rs.getBoolean("simulated"),
                    instant(rs.getTimestamp("updated_at"))) : null;
            UUID avatar = rs.getObject("avatar_file_id", UUID.class);
            return new Friend(rs.getObject("id", UUID.class), rs.getString("display_name"), avatar == null ? null : "/api/files/" + avatar,
                    instant(rs.getTimestamp("accepted_at")), sharing, pos);
        }, me.id(), me.id(), me.id());

        List<Request> incoming = jdbc.query("""
                SELECT f.id, u.id AS uid, u.display_name, f.created_at FROM friendships f JOIN users u ON u.id = f.requester_id
                WHERE f.addressee_id = ? AND f.status = 'PENDING' AND NOT u.disabled ORDER BY f.created_at DESC""",
                (rs, i) -> new Request(rs.getObject("id", UUID.class), rs.getObject("uid", UUID.class), rs.getString("display_name"),
                        instant(rs.getTimestamp("created_at"))), me.id());
        List<Request> outgoing = jdbc.query("""
                SELECT f.id, u.id AS uid, u.display_name, f.created_at FROM friendships f JOIN users u ON u.id = f.addressee_id
                WHERE f.requester_id = ? AND f.status = 'PENDING' ORDER BY f.created_at DESC""",
                (rs, i) -> new Request(rs.getObject("id", UUID.class), rs.getObject("uid", UUID.class), rs.getString("display_name"),
                        instant(rs.getTimestamp("created_at"))), me.id());

        List<Instant> until = jdbc.query("SELECT sharing_until FROM location_shares WHERE user_id = ? AND sharing_until > now()",
                (rs, i) -> instant(rs.getTimestamp(1)), me.id());
        Set<UUID> circle = new HashSet<>(friends.stream().map(Friend::userId).toList());
        circle.add(me.id());
        List<Meetup> meetups = jdbc.query("""
                SELECT m.id, m.created_by, u.display_name, m.label, m.lat, m.lng, m.meet_at, m.expires_at
                FROM meetups m JOIN users u ON u.id = m.created_by WHERE m.expires_at > now() ORDER BY m.created_at DESC LIMIT 50""",
                (rs, i) -> new Meetup(rs.getObject("id", UUID.class), rs.getObject("created_by", UUID.class), rs.getString("display_name"),
                        rs.getString("label"), rs.getDouble("lat"), rs.getDouble("lng"), instant(rs.getTimestamp("meet_at")),
                        instant(rs.getTimestamp("expires_at")))).stream().filter(m -> circle.contains(m.createdBy())).toList();
        return new SquadView(code, new Sharing(!until.isEmpty(), until.isEmpty() ? null : until.getFirst()), friends, incoming, outgoing, meetups);
    }

    /** Sends a friend request by code. If they already asked you, you become friends straight away. */
    @Transactional
    public SquadView add(AuthUser me, AddRequest req) {
        // Codes are 8 random characters (31^8); the limit makes guessing pointless anyway.
        limiter.require("friend-add:" + me.id(), 8, 10);
        String code = req.code().trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        User other = users.findByFriendCode(code).filter(u -> !u.isDisabled()).orElse(null);
        if (other == null) {
            // Wrong codes cost more: a handful of typos is fine, trying codes in a loop is not.
            limiter.require("friend-miss:" + me.id(), 6, 2);
            throw ApiException.notFound("Nobody with that code");
        }
        if (other.getId().equals(me.id())) throw ApiException.badRequest("That is your own code");
        List<Map<String, Object>> existing = jdbc.queryForList(
                "SELECT id, requester_id, status FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)",
                me.id(), other.getId(), other.getId(), me.id());
        if (!existing.isEmpty()) {
            Map<String, Object> f = existing.getFirst();
            if ("PENDING".equals(f.get("status")) && other.getId().equals(f.get("requester_id"))) {
                accept(me, (UUID) f.get("id"));
            }
            return view(me);
        }
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO friendships (id, requester_id, addressee_id, status) VALUES (?, ?, ?, 'PENDING')", id, me.id(), other.getId());
        notifications.notify(other.getId(), NotificationKind.FRIEND, me.name() + " wants to join your squad",
                "Accept to see each other on the festival map while you both share your location.", "FRIENDSHIP", id);
        realtime.toUser(other.getId(), "squad.changed", Map.of("reason", "request"));
        audit.record(me.id(), "squad.request", "user", other.getId(), null);
        return view(me);
    }

    @Transactional
    public SquadView accept(AuthUser me, UUID requestId) {
        Map<String, Object> f = pending(requestId);
        if (!me.id().equals(f.get("addressee_id"))) throw ApiException.notFound("Request");
        jdbc.update("UPDATE friendships SET status = 'ACCEPTED', accepted_at = now() WHERE id = ?", requestId);
        UUID requester = (UUID) f.get("requester_id");
        notifications.notify(requester, NotificationKind.FRIEND, me.name() + " joined your squad",
                "You can now find each other on the map when you share your location.", "FRIENDSHIP", requestId);
        realtime.toUser(requester, "squad.changed", Map.of("reason", "accepted"));
        return view(me);
    }

    /** Declines an incoming request or withdraws an outgoing one. */
    @Transactional
    public SquadView dismiss(AuthUser me, UUID requestId) {
        Map<String, Object> f = pending(requestId);
        if (!me.id().equals(f.get("addressee_id")) && !me.id().equals(f.get("requester_id"))) throw ApiException.notFound("Request");
        jdbc.update("DELETE FROM friendships WHERE id = ?", requestId);
        return view(me);
    }

    @Transactional
    public SquadView remove(AuthUser me, UUID friendId) {
        int n = jdbc.update("DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)",
                me.id(), friendId, friendId, me.id());
        if (n > 0) realtime.toUser(friendId, "squad.changed", Map.of("reason", "removed"));
        return view(me);
    }

    /** Starts sharing for N minutes (on the selected festival); 0 means ghost mode. */
    @Transactional
    public SquadView sharing(AuthUser me, SharingRequest req) {
        if (req.minutes() == 0) {
            stopSharing(me.id(), me.name());
            return view(me);
        }
        User user = users.findById(me.id()).orElseThrow(ApiException::forbidden);
        if (user.getSelectedFestivalId() == null) throw ApiException.badRequest("Choose a festival first");
        Instant until = Instant.now().plus(req.minutes(), ChronoUnit.MINUTES);
        jdbc.update("""
                INSERT INTO location_shares (user_id, festival_id, sharing_until) VALUES (?, ?, ?)
                ON CONFLICT (user_id) DO UPDATE SET festival_id = EXCLUDED.festival_id, sharing_until = EXCLUDED.sharing_until""",
                me.id(), user.getSelectedFestivalId(), Timestamp.from(until));
        audit.record(me.id(), "squad.share_on", "user", me.id(), req.minutes() + " min");
        return view(me);
    }

    /** Latest position from the phone. Ignored unless sharing is on; forwarded only to friends. */
    @Transactional
    public void location(AuthUser me, LocationRequest req) {
        limiter.require("loc:" + me.id(), 10, 40);
        Festival f = sharingFestival(me.id());
        if (f == null) throw new ApiException(org.springframework.http.HttpStatus.CONFLICT, "not_sharing", "Location sharing is off");
        // Positions far outside the festival are not stored (e.g. someone who forgot to stop sharing at home).
        if (Math.abs(req.lat() - f.getCenterLat()) > 0.03 || Math.abs(req.lng() - f.getCenterLng()) > 0.04) {
            throw ApiException.badRequest("You are not at the festival");
        }
        store(me.id(), me.name(), req.lat(), req.lng(), req.accuracy(), req.heading(), req.simulated());
    }

    /** Writes a position and pushes it to accepted friends. Also used by the demo simulator. */
    public void store(UUID userId, String name, double lat, double lng, Float accuracy, Float heading, boolean simulated) {
        Instant now = Instant.now();
        jdbc.update("UPDATE location_shares SET lat = ?, lng = ?, accuracy_m = ?, heading = ?, simulated = ?, updated_at = ? WHERE user_id = ?",
                lat, lng, accuracy, heading, simulated, Timestamp.from(now), userId);
        LocationEvent e = new LocationEvent(userId, name, new Position(lat, lng, accuracy, heading, simulated, now));
        for (UUID friend : friendIds(userId)) realtime.toUser(friend, "squad.location", e);
    }

    @Transactional
    public SquadView meetup(AuthUser me, MeetupRequest req) {
        limiter.require("meetup:" + me.id(), 5, 10);
        User user = users.findById(me.id()).orElseThrow(ApiException::forbidden);
        if (user.getSelectedFestivalId() == null) throw ApiException.badRequest("Choose a festival first");
        String label = Text.cleanLine(req.label());
        if (label == null) throw ApiException.badRequest("Name the meeting point");
        Instant expires = (req.meetAt() != null ? req.meetAt() : Instant.now()).plus(2, ChronoUnit.HOURS);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO meetups (id, festival_id, created_by, label, lat, lng, meet_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                id, user.getSelectedFestivalId(), me.id(), label, req.lat(), req.lng(),
                req.meetAt() == null ? null : Timestamp.from(req.meetAt()), Timestamp.from(expires));
        for (UUID friend : friendIds(me.id())) {
            notifications.notify(friend, NotificationKind.FRIEND, me.name() + ": meet at " + Text.truncate(label, 60),
                    "Open the map to get walking directions to the meeting point.", "MEETUP", id);
            realtime.toUser(friend, "squad.changed", Map.of("reason", "meetup"));
        }
        return view(me);
    }

    @Transactional
    public SquadView deleteMeetup(AuthUser me, UUID id) {
        jdbc.update("DELETE FROM meetups WHERE id = ? AND created_by = ?", id, me.id());
        for (UUID friend : friendIds(me.id())) realtime.toUser(friend, "squad.changed", Map.of("reason", "meetup"));
        return view(me);
    }

    /** Expired shares are deleted, and friends are told the person went offline. */
    @Scheduled(fixedDelay = 60_000, initialDelay = 30_000)
    @Transactional
    public void expireShares() {
        List<Map<String, Object>> expired = jdbc.queryForList(
                "SELECT s.user_id, u.display_name FROM location_shares s JOIN users u ON u.id = s.user_id WHERE s.sharing_until <= now()");
        for (Map<String, Object> row : expired) stopSharing((UUID) row.get("user_id"), (String) row.get("display_name"));
        jdbc.update("DELETE FROM meetups WHERE expires_at <= now()");
    }

    void stopSharing(UUID userId, String name) {
        int n = jdbc.update("DELETE FROM location_shares WHERE user_id = ?", userId);
        if (n == 0) return;
        LocationEvent off = new LocationEvent(userId, name, null);
        for (UUID friend : friendIds(userId)) realtime.toUser(friend, "squad.location", off);
    }

    List<UUID> friendIds(UUID userId) {
        return jdbc.queryForList("""
                SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END FROM friendships
                WHERE status = 'ACCEPTED' AND (requester_id = ? OR addressee_id = ?)""", UUID.class, userId, userId, userId);
    }

    private Festival sharingFestival(UUID userId) {
        List<UUID> ids = jdbc.queryForList("SELECT festival_id FROM location_shares WHERE user_id = ? AND sharing_until > now()", UUID.class, userId);
        return ids.isEmpty() ? null : festivals.require(ids.getFirst());
    }

    private Map<String, Object> pending(UUID id) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM friendships WHERE id = ? AND status = 'PENDING'", id);
        if (rows.isEmpty()) throw ApiException.notFound("Request");
        return rows.getFirst();
    }

    /** Every account gets a friend code the first time it opens Squad. */
    String ensureCode(User user) {
        if (user.getFriendCode() != null) return user.getFriendCode();
        for (int attempt = 0; attempt < 10; attempt++) {
            String code = randomCode();
            if (users.findByFriendCode(code).isEmpty()) {
                user.setFriendCode(code);
                users.saveAndFlush(user);
                return code;
            }
        }
        throw new IllegalStateException("Could not allocate a friend code");
    }

    static String randomCode() {
        char[] c = new char[8];
        for (int i = 0; i < c.length; i++) c[i] = CODE_ALPHABET[RANDOM.nextInt(CODE_ALPHABET.length)];
        return new String(c);
    }

    private static Instant instant(Timestamp t) { return t == null ? null : t.toInstant(); }
}
