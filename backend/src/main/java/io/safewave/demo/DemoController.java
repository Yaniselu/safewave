package io.safewave.demo;

import io.safewave.ai.AiService;
import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.crowd.CrowdSimulator;
import io.safewave.festival.ZoneDirectory;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

/** Simulation controls for demos. Disabled entirely when safewave.demo.enabled=false. */
@RestController
@RequestMapping("/api/ops/festivals/{festivalId}/demo")
public class DemoController {
    private final DemoProperties props;
    private final DemoSeeder seeder;
    private final CrowdSimulator simulator;
    private final ZoneDirectory zones;
    private final AccessService access;
    private final AiService ai;
    private final RealtimePublisher realtime;
    private final AuditService audit;

    public DemoController(DemoProperties props, DemoSeeder seeder, CrowdSimulator simulator, ZoneDirectory zones,
                          AccessService access, AiService ai, RealtimePublisher realtime, AuditService audit) {
        this.props = props;
        this.seeder = seeder;
        this.simulator = simulator;
        this.zones = zones;
        this.access = access;
        this.ai = ai;
        this.realtime = realtime;
        this.audit = audit;
    }

    public record SurgeRequest(@NotNull UUID zoneId, @Min(0) @Max(100) int densityPct, @Min(1) @Max(120) int minutes) {}

    @PostMapping("/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reset(AuthUser user, @PathVariable UUID festivalId) {
        guard(user, festivalId);
        simulator.clearSurges();
        seeder.reset(festivalId);
        ai.clearCache();
        audit.record(user.id(), "demo.reset", "festival", festivalId, null);
        realtime.toOps(festivalId, "demo.reset", Map.of());
        realtime.toPublic(festivalId, "demo.reset", Map.of());
    }

    @PostMapping("/surge")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void surge(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody SurgeRequest req) {
        guard(user, festivalId);
        zones.find(festivalId, req.zoneId()).orElseThrow(() -> ApiException.notFound("Zone"));
        simulator.surge(req.zoneId(), req.densityPct(), Duration.ofMinutes(req.minutes()));
        audit.record(user.id(), "demo.surge", "zone", req.zoneId(), req.densityPct() + "% for " + req.minutes() + " min");
    }

    @DeleteMapping("/surge")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clear(AuthUser user, @PathVariable UUID festivalId) {
        guard(user, festivalId);
        simulator.clearSurges();
    }

    @GetMapping
    public Map<String, Object> info(AuthUser user, @PathVariable UUID festivalId) {
        access.requireOpsAccess(user, festivalId);
        return Map.of("enabled", props.enabled(), "crowdSource", "SIMULATED");
    }

    private void guard(AuthUser user, UUID festivalId) {
        if (!props.enabled()) throw ApiException.notFound("Demo controls");
        access.requireManager(user, festivalId);
    }
}
