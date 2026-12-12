package io.safewave.alert;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.FestivalService;
import io.safewave.festival.ZoneDirectory;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

/** Official announcements. Only managers publish; AI can draft but a human always reviews and sends. */
@Service
public class AlertService {
    private final AlertRepository alerts;
    private final FestivalService festivals;
    private final ZoneDirectory zones;
    private final AccessService access;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final AuditService audit;

    public AlertService(AlertRepository alerts, FestivalService festivals, ZoneDirectory zones, AccessService access,
                        RealtimePublisher realtime, RateLimiter limiter, AuditService audit) {
        this.alerts = alerts;
        this.festivals = festivals;
        this.zones = zones;
        this.access = access;
        this.realtime = realtime;
        this.limiter = limiter;
        this.audit = audit;
    }

    public record CreateRequest(@NotBlank @Size(max = 80) String title, @NotBlank @Size(max = 400) String message,
                                @NotNull AlertPriority priority, UUID zoneId,
                                @Min(5) @Max(720) Integer expiresInMinutes, Boolean aiAssisted) {}

    public record AlertView(UUID id, UUID festivalId, UUID zoneId, String zoneName, String title, String message,
                            AlertPriority priority, AlertSource source, boolean active, Instant publishedAt, Instant expiresAt) {}

    @Transactional(readOnly = true)
    public List<AlertView> active(UUID festivalId) {
        festivals.require(festivalId);
        return alerts.findActive(festivalId, Instant.now()).stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public List<AlertView> history(AuthUser user, UUID festivalId) {
        access.requireOpsAccess(user, festivalId);
        return alerts.findTop100ByFestivalIdOrderByPublishedAtDesc(festivalId).stream().map(this::view).toList();
    }

    @Transactional
    public AlertView publish(AuthUser user, UUID festivalId, CreateRequest req) {
        access.requireManager(user, festivalId);
        limiter.require("alert:" + user.id(), 5, 10);
        if (req.zoneId() != null) zones.find(festivalId, req.zoneId()).orElseThrow(() -> ApiException.badRequest("Unknown zone"));
        String title = Text.cleanLine(req.title());
        String message = Text.clean(req.message());
        if (title == null || message == null) throw ApiException.badRequest("Title and message are required");
        Alert a = new Alert();
        a.setFestivalId(festivalId);
        a.setZoneId(req.zoneId());
        a.setTitle(title);
        a.setMessage(message);
        a.setPriority(req.priority());
        a.setSource(Boolean.TRUE.equals(req.aiAssisted()) ? AlertSource.AI_ASSISTED : AlertSource.MANUAL);
        a.setCreatedBy(user.id());
        a.setExpiresAt(Instant.now().plus(req.expiresInMinutes() == null ? 60 : req.expiresInMinutes(), ChronoUnit.MINUTES));
        alerts.save(a);
        AlertView v = view(a);
        realtime.toPublic(festivalId, "alert.published", v);
        realtime.toOps(festivalId, "alert.published", v);
        audit.record(user.id(), "alert.publish", "alert", a.getId(), a.getPriority() + " " + title);
        return v;
    }

    @Transactional
    public AlertView expire(AuthUser user, UUID id) {
        Alert a = alerts.findById(id).orElseThrow(() -> ApiException.notFound("Alert"));
        access.requireManager(user, a.getFestivalId());
        if (a.isActive(Instant.now())) a.setExpiresAt(Instant.now());
        AlertView v = view(a);
        realtime.toPublic(a.getFestivalId(), "alert.expired", v);
        realtime.toOps(a.getFestivalId(), "alert.expired", v);
        audit.record(user.id(), "alert.expire", "alert", id, null);
        return v;
    }

    private Instant lastSweep = Instant.now().minus(1, ChronoUnit.MINUTES);

    /**
     * Alerts that reach their expiry time on their own are announced too, so every phone and every
     * Control screen drops them at the same moment without a reload.
     */
    @Scheduled(initialDelay = 15_000, fixedDelay = 15_000)
    @Transactional(readOnly = true)
    public void announceExpired() {
        Instant now = Instant.now();
        for (Alert a : alerts.findByExpiresAtGreaterThanAndExpiresAtLessThanEqual(lastSweep, now)) {
            AlertView v = view(a);
            realtime.toPublic(a.getFestivalId(), "alert.expired", v);
            realtime.toOps(a.getFestivalId(), "alert.expired", v);
        }
        lastSweep = now;
    }

    private AlertView view(Alert a) {
        return new AlertView(a.getId(), a.getFestivalId(), a.getZoneId(), zones.name(a.getFestivalId(), a.getZoneId()), a.getTitle(),
                a.getMessage(), a.getPriority(), a.getSource(), a.isActive(Instant.now()), a.getPublishedAt(), a.getExpiresAt());
    }
}
