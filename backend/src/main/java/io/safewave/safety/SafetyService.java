package io.safewave.safety;

import io.safewave.alert.AlertPriority;
import io.safewave.alert.AlertService;
import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.Festival;
import io.safewave.festival.FestivalDtos;
import io.safewave.festival.FestivalService;
import io.safewave.festival.Zone;
import io.safewave.festival.ZoneDirectory;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Crowd-safety controls for managers: closing zones or walkways (participants' navigation routes
 * around them) and evacuation mode (every phone switches to guidance towards the nearest exit).
 * Nothing here runs automatically: a person starts and ends each action, and each is audited.
 */
@Service
public class SafetyService {
    private final ClosureRepository closures;
    private final FestivalService festivals;
    private final ZoneDirectory zones;
    private final AccessService access;
    private final AlertService alerts;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    public SafetyService(ClosureRepository closures, FestivalService festivals, ZoneDirectory zones, AccessService access,
                         AlertService alerts, RealtimePublisher realtime, RateLimiter limiter, AuditService audit,
                         JdbcTemplate jdbc, JsonMapper json) {
        this.closures = closures;
        this.festivals = festivals;
        this.zones = zones;
        this.access = access;
        this.alerts = alerts;
        this.realtime = realtime;
        this.limiter = limiter;
        this.audit = audit;
        this.jdbc = jdbc;
        this.json = json;
    }

    /** Either a zone or a walkway polyline ([[lng, lat], ...], 2–20 points). */
    public record ClosureRequest(UUID zoneId, List<List<Double>> path, @NotBlank @Size(max = 200) String reason) {}

    public record EvacuationRequest(@NotBlank @Size(max = 300) String message) {}

    @Transactional(readOnly = true)
    public List<FestivalDtos.ClosureView> active(UUID festivalId) {
        festivals.require(festivalId);
        return closures.findByFestivalIdAndEndedAtIsNullOrderByCreatedAt(festivalId).stream().map(this::view).toList();
    }

    @Transactional
    public FestivalDtos.ClosureView close(AuthUser user, UUID festivalId, ClosureRequest req) {
        access.requireManager(user, festivalId);
        limiter.require("closure:" + user.id(), 10, 20);
        String reason = Text.cleanLine(req.reason());
        if (reason == null) throw ApiException.badRequest("A reason is required");
        boolean hasZone = req.zoneId() != null;
        boolean hasPath = req.path() != null && !req.path().isEmpty();
        if (hasZone == hasPath) throw ApiException.badRequest("Close either a zone or a walkway");
        Closure c = new Closure();
        c.setFestivalId(festivalId);
        c.setReason(reason);
        c.setCreatedBy(user.id());
        if (hasZone) {
            zones.find(festivalId, req.zoneId()).orElseThrow(() -> ApiException.badRequest("Unknown zone"));
            c.setZoneId(req.zoneId());
        } else {
            Festival f = festivals.require(festivalId);
            if (req.path().size() < 2 || req.path().size() > 20) throw ApiException.badRequest("A walkway needs 2 to 20 points");
            for (List<Double> p : req.path()) {
                if (p == null || p.size() != 2 || p.get(0) == null || p.get(1) == null) throw ApiException.badRequest("Invalid point");
                if (Math.abs(p.get(0) - f.getCenterLng()) > 0.05 || Math.abs(p.get(1) - f.getCenterLat()) > 0.05) {
                    throw ApiException.badRequest("The walkway must be inside the festival");
                }
            }
            c.setPath(json.writeValueAsString(req.path()));
        }
        closures.save(c);
        FestivalDtos.ClosureView v = view(c);
        realtime.toPublic(festivalId, "closure.created", v);
        realtime.toOps(festivalId, "closure.created", v);
        audit.record(user.id(), "safety.close", "closure", c.getId(), (v.zoneName() != null ? v.zoneName() : "walkway") + ": " + reason);
        return v;
    }

    @Transactional
    public void reopen(AuthUser user, UUID closureId) {
        Closure c = closures.findById(closureId).orElseThrow(() -> ApiException.notFound("Closure"));
        access.requireManager(user, c.getFestivalId());
        if (c.getEndedAt() != null) return;
        c.setEndedAt(Instant.now());
        realtime.toPublic(c.getFestivalId(), "closure.ended", view(c));
        realtime.toOps(c.getFestivalId(), "closure.ended", view(c));
        audit.record(user.id(), "safety.reopen", "closure", c.getId(), c.getReason());
    }

    @Transactional
    public FestivalDtos.Evacuation startEvacuation(AuthUser user, UUID festivalId, EvacuationRequest req) {
        access.requireManager(user, festivalId);
        limiter.require("evac:" + user.id(), 3, 6);
        String message = Text.clean(req.message());
        if (message == null) throw ApiException.badRequest("A message is required");
        Festival f = festivals.require(festivalId);
        f.setEvacuationActive(true);
        f.setEvacuationMessage(message);
        f.setEvacuationStartedAt(Instant.now());
        FestivalDtos.Evacuation e = FestivalDtos.Evacuation.of(f);
        realtime.toPublic(festivalId, "evacuation", e);
        realtime.toOps(festivalId, "evacuation", e);
        alerts.publish(user, festivalId, new AlertService.CreateRequest("Evacuation: follow the exit route", Text.truncate(message, 400),
                AlertPriority.CRITICAL, null, 240, false));
        // An inbox entry for everyone following this festival, so it is there even after a reconnect.
        jdbc.update("""
                INSERT INTO notifications (id, user_id, kind, title, body, ref_type, created_at)
                SELECT gen_random_uuid(), id, 'ALERT', 'Evacuation in progress', ?, 'EVACUATION', now()
                FROM users WHERE selected_festival_id = ? AND role_id = 1 AND NOT disabled""", Text.truncate(message, 500), festivalId);
        audit.record(user.id(), "safety.evacuation_start", "festival", festivalId, message);
        return e;
    }

    @Transactional
    public FestivalDtos.Evacuation endEvacuation(AuthUser user, UUID festivalId) {
        access.requireManager(user, festivalId);
        Festival f = festivals.require(festivalId);
        if (!f.isEvacuationActive()) return FestivalDtos.Evacuation.of(f);
        f.setEvacuationActive(false);
        FestivalDtos.Evacuation e = FestivalDtos.Evacuation.of(f);
        realtime.toPublic(festivalId, "evacuation", e);
        realtime.toOps(festivalId, "evacuation", e);
        audit.record(user.id(), "safety.evacuation_end", "festival", festivalId, null);
        return e;
    }

    FestivalDtos.ClosureView view(Closure c) {
        String zoneName = c.getZoneId() == null ? null : zones.find(c.getFestivalId(), c.getZoneId()).map(Zone::getName).orElse(null);
        return new FestivalDtos.ClosureView(c.getId(), c.getZoneId(), zoneName, c.getPath(), c.getReason(), c.getCreatedAt());
    }
}
