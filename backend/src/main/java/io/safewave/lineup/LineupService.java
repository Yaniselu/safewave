package io.safewave.lineup;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.Festival;
import io.safewave.festival.FestivalService;
import io.safewave.festival.Venue;
import io.safewave.festival.VenueKind;
import io.safewave.festival.VenueRepository;
import io.safewave.notification.NotificationKind;
import io.safewave.notification.NotificationService;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * The line-up: who plays where and when, and every change to it. Delays, cancellations and stage
 * moves are pushed live to all apps, and everyone who starred the set gets a notification.
 */
@Service
public class LineupService {
    /** The demo festival is in Romania; times in notification texts are local festival time. */
    static final ZoneId FESTIVAL_TZ = ZoneId.of("Europe/Bucharest");
    private static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm").withZone(FESTIVAL_TZ);

    private final PerformanceRepository performances;
    private final VenueRepository venues;
    private final FestivalService festivals;
    private final AccessService access;
    private final NotificationService notifications;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final JdbcTemplate jdbc;

    public LineupService(PerformanceRepository performances, VenueRepository venues, FestivalService festivals, AccessService access,
                         NotificationService notifications, RealtimePublisher realtime, RateLimiter limiter, AuditService audit,
                         JdbcTemplate jdbc) {
        this.performances = performances;
        this.venues = venues;
        this.festivals = festivals;
        this.access = access;
        this.notifications = notifications;
        this.realtime = realtime;
        this.limiter = limiter;
        this.audit = audit;
        this.jdbc = jdbc;
    }

    public record StageView(UUID id, String name, UUID zoneId) {}

    public record PerformanceView(UUID id, UUID stageId, String stage, UUID zoneId, String artist, String genre, String description,
                                  Instant startsAt, Instant endsAt, Instant originalStartsAt, long delayMinutes,
                                  PerformanceStatus status, String note, boolean favorite, long fans, Instant updatedAt) {}

    public record LineupView(String notice, String noticeLevel, List<StageView> stages, List<PerformanceView> performances, Instant serverTime) {}

    public record SaveRequest(@NotNull UUID stageId, @NotBlank @Size(max = 80) String artist, @Size(max = 40) String genre,
                              @Size(max = 300) String description, @NotNull Instant startsAt, @NotNull Instant endsAt) {}

    public record DelayRequest(@Min(5) @Max(180) int minutes, @Size(max = 200) String note, boolean cascade) {}

    public record NoteRequest(@Size(max = 200) String note) {}

    public record NoticeRequest(@Size(max = 200) String notice, String level) {}

    // ---- participants -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public LineupView lineup(UUID festivalId, UUID userId) {
        Festival f = festivals.require(festivalId);
        Set<UUID> favorites = userId == null ? Set.of() : new HashSet<>(jdbc.queryForList(
                "SELECT performance_id FROM performance_favorites WHERE user_id = ?", UUID.class, userId));
        return new LineupView(f.getNotice(), f.getNoticeLevel(), stages(festivalId),
                views(festivalId, favorites, Map.of()), Instant.now());
    }

    @Transactional
    public void favorite(AuthUser user, UUID performanceId, boolean on) {
        Performance p = performances.findById(performanceId).orElseThrow(() -> ApiException.notFound("Set"));
        limiter.require("fav:" + user.id(), 30, 60);
        if (on) {
            jdbc.update("INSERT INTO performance_favorites (user_id, performance_id) VALUES (?, ?) ON CONFLICT DO NOTHING", user.id(), p.getId());
        } else {
            jdbc.update("DELETE FROM performance_favorites WHERE user_id = ? AND performance_id = ?", user.id(), p.getId());
        }
    }

    // ---- organizers ---------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public LineupView opsLineup(AuthUser user, UUID festivalId) {
        access.requireOpsAccess(user, festivalId);
        Festival f = festivals.require(festivalId);
        Map<UUID, Long> fans = new HashMap<>();
        jdbc.query("""
                SELECT f.performance_id, count(*) FROM performance_favorites f
                JOIN performances p ON p.id = f.performance_id WHERE p.festival_id = ? GROUP BY f.performance_id""",
                rs -> { fans.put(rs.getObject(1, UUID.class), rs.getLong(2)); }, festivalId);
        return new LineupView(f.getNotice(), f.getNoticeLevel(), stages(festivalId), views(festivalId, Set.of(), fans), Instant.now());
    }

    @Transactional
    public PerformanceView create(AuthUser user, UUID festivalId, SaveRequest req) {
        access.requireManager(user, festivalId);
        Venue stage = requireStage(festivalId, req.stageId());
        Performance p = new Performance();
        p.setFestivalId(festivalId);
        apply(p, stage, req);
        p.setOriginalStartsAt(p.getStartsAt());
        performances.save(p);
        audit.record(user.id(), "lineup.create", "performance", p.getId(), p.getArtist() + " @ " + stage.getName());
        return publish(festivalId, List.of(p)).getFirst();
    }

    @Transactional
    public PerformanceView update(AuthUser user, UUID id, SaveRequest req) {
        Performance p = require(id);
        access.requireManager(user, p.getFestivalId());
        Venue stage = requireStage(p.getFestivalId(), req.stageId());
        UUID oldStage = p.getStageVenueId();
        Instant oldStart = p.getStartsAt();
        apply(p, stage, req);
        if (p.getStatus() != PerformanceStatus.CANCELLED) {
            p.setStatus(p.getStartsAt().isAfter(p.getOriginalStartsAt()) ? PerformanceStatus.DELAYED : PerformanceStatus.SCHEDULED);
        }
        audit.record(user.id(), "lineup.update", "performance", p.getId(), p.getArtist());
        if (!oldStage.equals(p.getStageVenueId())) {
            notifyFans(p, p.getArtist() + " moved to " + stage.getName(), "Now at " + HM.format(p.getStartsAt()) + " on " + stage.getName() + ".");
        } else if (!oldStart.equals(p.getStartsAt())) {
            notifyFans(p, p.getArtist() + ": new time " + HM.format(p.getStartsAt()), "On " + stage.getName() + ", until " + HM.format(p.getEndsAt()) + ".");
        }
        return publish(p.getFestivalId(), List.of(p)).getFirst();
    }

    /** Pushes a set (and, with cascade, every later set on the same stage) back by N minutes. */
    @Transactional
    public List<PerformanceView> delay(AuthUser user, UUID id, DelayRequest req) {
        Performance p = require(id);
        access.requireManager(user, p.getFestivalId());
        limiter.require("lineup:" + user.id(), 20, 40);
        if (p.getStatus() == PerformanceStatus.CANCELLED) throw ApiException.badRequest("The set is cancelled");
        Duration shift = Duration.ofMinutes(req.minutes());
        String note = Text.cleanLine(req.note());
        List<Performance> changed = new ArrayList<>();
        changed.add(p);
        if (req.cascade()) {
            for (Performance later : performances.findByStageVenueIdOrderByStartsAt(p.getStageVenueId())) {
                if (!later.getId().equals(p.getId()) && !later.getStartsAt().isBefore(p.getStartsAt())
                        && later.getStatus() != PerformanceStatus.CANCELLED) changed.add(later);
            }
        }
        String stage = stageName(p.getStageVenueId());
        for (Performance c : changed) {
            c.setStartsAt(c.getStartsAt().plus(shift));
            c.setEndsAt(c.getEndsAt().plus(shift));
            c.setStatus(c.getStartsAt().isAfter(c.getOriginalStartsAt()) ? PerformanceStatus.DELAYED : PerformanceStatus.SCHEDULED);
            if (c == p && note != null) c.setNote(note);
            c.setUpdatedAt(Instant.now());
            long late = ChronoUnit.MINUTES.between(c.getOriginalStartsAt(), c.getStartsAt());
            notifyFans(c, c.getArtist() + " is running " + late + " min late",
                    "Now starts at " + HM.format(c.getStartsAt()) + " on " + stage + (c == p && note != null ? ". " + note : "."));
        }
        audit.record(user.id(), "lineup.delay", "performance", p.getId(),
                p.getArtist() + " +" + req.minutes() + " min" + (req.cascade() ? " (and " + (changed.size() - 1) + " later sets)" : ""));
        return publish(p.getFestivalId(), changed);
    }

    @Transactional
    public PerformanceView cancel(AuthUser user, UUID id, NoteRequest req) {
        Performance p = require(id);
        access.requireManager(user, p.getFestivalId());
        p.setStatus(PerformanceStatus.CANCELLED);
        p.setNote(Text.cleanLine(req == null ? null : req.note()));
        p.setUpdatedAt(Instant.now());
        notifyFans(p, p.getArtist() + " is cancelled", p.getNote() != null ? p.getNote() : "We are sorry. Check the line-up for other sets.");
        audit.record(user.id(), "lineup.cancel", "performance", p.getId(), p.getArtist());
        return publish(p.getFestivalId(), List.of(p)).getFirst();
    }

    @Transactional
    public PerformanceView restore(AuthUser user, UUID id) {
        Performance p = require(id);
        access.requireManager(user, p.getFestivalId());
        p.setStatus(p.getStartsAt().isAfter(p.getOriginalStartsAt()) ? PerformanceStatus.DELAYED : PerformanceStatus.SCHEDULED);
        p.setNote(null);
        p.setUpdatedAt(Instant.now());
        notifyFans(p, p.getArtist() + " is back on", "At " + HM.format(p.getStartsAt()) + " on " + stageName(p.getStageVenueId()) + ".");
        audit.record(user.id(), "lineup.restore", "performance", p.getId(), p.getArtist());
        return publish(p.getFestivalId(), List.of(p)).getFirst();
    }

    @Transactional
    public void delete(AuthUser user, UUID id) {
        Performance p = require(id);
        access.requireManager(user, p.getFestivalId());
        performances.delete(p);
        realtime.toPublic(p.getFestivalId(), "lineup.removed", Map.of("id", p.getId()));
        realtime.toOps(p.getFestivalId(), "lineup.removed", Map.of("id", p.getId()));
        audit.record(user.id(), "lineup.delete", "performance", p.getId(), p.getArtist());
    }

    /** Festival-wide status line, e.g. "Gates open 30 min late". Blank clears it. */
    @Transactional
    public LineupView setNotice(AuthUser user, UUID festivalId, NoticeRequest req) {
        access.requireManager(user, festivalId);
        Festival f = festivals.require(festivalId);
        String notice = Text.cleanLine(req.notice());
        String level = req.level() == null ? "INFO" : req.level().trim().toUpperCase(Locale.ROOT);
        if (!Set.of("INFO", "DELAY", "WARNING").contains(level)) throw ApiException.badRequest("Unknown level");
        f.setNotice(notice);
        f.setNoticeLevel(notice == null ? null : level);
        Map<String, Object> payload = new HashMap<>();
        payload.put("notice", f.getNotice());
        payload.put("level", f.getNoticeLevel());
        realtime.toPublic(festivalId, "festival.notice", payload);
        realtime.toOps(festivalId, "festival.notice", payload);
        audit.record(user.id(), "festival.notice", "festival", festivalId, notice == null ? "cleared" : level + ": " + notice);
        return opsLineup(user, festivalId);
    }

    // ---- helpers ------------------------------------------------------------------------------

    private Performance require(UUID id) {
        return performances.findById(id).orElseThrow(() -> ApiException.notFound("Set"));
    }

    private Venue requireStage(UUID festivalId, UUID stageId) {
        Venue v = venues.findById(stageId).orElseThrow(() -> ApiException.badRequest("Unknown stage"));
        if (!v.getFestivalId().equals(festivalId) || v.getKind() != VenueKind.STAGE) throw ApiException.badRequest("Unknown stage");
        return v;
    }

    private void apply(Performance p, Venue stage, SaveRequest req) {
        String artist = Text.cleanLine(req.artist());
        if (artist == null) throw ApiException.badRequest("Artist is required");
        if (!req.endsAt().isAfter(req.startsAt())) throw ApiException.badRequest("The set must end after it starts");
        if (Duration.between(req.startsAt(), req.endsAt()).toHours() > 8) throw ApiException.badRequest("A set can last at most 8 hours");
        p.setStageVenueId(stage.getId());
        p.setArtist(artist);
        p.setGenre(Text.cleanLine(req.genre()));
        p.setDescription(Text.clean(req.description()));
        p.setStartsAt(req.startsAt().truncatedTo(ChronoUnit.MINUTES));
        p.setEndsAt(req.endsAt().truncatedTo(ChronoUnit.MINUTES));
        p.setUpdatedAt(Instant.now());
    }

    private List<StageView> stages(UUID festivalId) {
        return venues.findByFestivalId(festivalId).stream().filter(v -> v.getKind() == VenueKind.STAGE)
                .map(v -> new StageView(v.getId(), v.getName(), v.getZoneId())).toList();
    }

    private String stageName(UUID stageId) {
        return venues.findById(stageId).map(Venue::getName).orElse("the stage");
    }

    private List<PerformanceView> views(UUID festivalId, Set<UUID> favorites, Map<UUID, Long> fans) {
        Map<UUID, Venue> stages = venues.findByFestivalId(festivalId).stream().collect(Collectors.toMap(Venue::getId, v -> v));
        return performances.findByFestivalIdOrderByStartsAt(festivalId).stream()
                .map(p -> view(p, stages.get(p.getStageVenueId()), favorites.contains(p.getId()), fans.getOrDefault(p.getId(), 0L))).toList();
    }

    private PerformanceView view(Performance p, Venue stage, boolean favorite, long fans) {
        return new PerformanceView(p.getId(), p.getStageVenueId(), stage == null ? "Stage" : stage.getName(), stage == null ? null : stage.getZoneId(),
                p.getArtist(), p.getGenre(), p.getDescription(), p.getStartsAt(), p.getEndsAt(), p.getOriginalStartsAt(),
                Math.max(0, ChronoUnit.MINUTES.between(p.getOriginalStartsAt(), p.getStartsAt())), p.getStatus(), p.getNote(),
                favorite, fans, p.getUpdatedAt());
    }

    /** Pushes changed sets to every app. The per-user favorite flag is kept client-side. */
    private List<PerformanceView> publish(UUID festivalId, List<Performance> changed) {
        Map<UUID, Venue> stages = venues.findByFestivalId(festivalId).stream().collect(Collectors.toMap(Venue::getId, v -> v));
        List<PerformanceView> out = changed.stream().map(p -> view(p, stages.get(p.getStageVenueId()), false, 0)).toList();
        realtime.toPublic(festivalId, "lineup.updated", out);
        realtime.toOps(festivalId, "lineup.updated", out);
        return out;
    }

    private void notifyFans(Performance p, String title, String body) {
        for (UUID fan : jdbc.queryForList("SELECT user_id FROM performance_favorites WHERE performance_id = ?", UUID.class, p.getId())) {
            notifications.notify(fan, NotificationKind.LINEUP, Text.truncate(title, 120), Text.truncate(body, 500), "PERFORMANCE", p.getId());
        }
    }
}
