package io.safewave.crowd;

import io.safewave.festival.*;
import io.safewave.realtime.RealtimePublisher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SIMULATED crowd sensor feed for the demo. Every reading is stored with source=SIMULATED and
 * the UI labels it as such. In production this is replaced by real inputs (ticket scans,
 * Wi-Fi/BLE counts, camera counts) writing to the same table.
 */
@Component
public class CrowdSimulator {
    private static final Logger log = LoggerFactory.getLogger(CrowdSimulator.class);

    private final CrowdProperties props;
    private final FestivalRepository festivals;
    private final ZoneRepository zones;
    private final CrowdMetricRepository metrics;
    private final CrowdService crowd;
    private final RealtimePublisher realtime;
    private final Random random = new Random();
    private final Map<UUID, Double> state = new ConcurrentHashMap<>();
    private final Map<UUID, Surge> surges = new ConcurrentHashMap<>();

    private record Surge(int target, Instant until) {}

    public CrowdSimulator(CrowdProperties props, FestivalRepository festivals, ZoneRepository zones,
                          CrowdMetricRepository metrics, CrowdService crowd, RealtimePublisher realtime) {
        this.props = props;
        this.festivals = festivals;
        this.zones = zones;
        this.metrics = metrics;
        this.crowd = crowd;
        this.realtime = realtime;
    }

    /** Demo control: push a zone towards a density for a while (e.g. headliner starts). */
    public void surge(UUID zoneId, int targetPct, Duration duration) {
        int target = Math.max(0, Math.min(100, targetPct));
        surges.put(zoneId, new Surge(target, Instant.now().plus(duration)));
        // Start close to the target so a live demo does not depend on how long the ramp takes.
        state.merge(zoneId, target - 4.0, Math::max);
    }

    public void clearSurges() {
        surges.clear();
    }

    @EventListener(ApplicationReadyEvent.class)
    @org.springframework.core.annotation.Order(10)
    @Transactional
    public void backfill() {
        if (!props.simulatorEnabled()) return;
        Instant now = Instant.now();
        for (Festival f : festivals.findAll()) {
            if (f.getStatus() != FestivalStatus.LIVE) continue;
            List<Zone> zs = zones.findByFestivalIdOrderBySortOrder(f.getId());
            if (zs.isEmpty() || !metrics.findLatestForZones(zs.stream().map(Zone::getId).toList()).isEmpty()) continue;
            // Three hours of history at 2-minute resolution, so trend charts have context.
            List<CrowdMetric> batch = new ArrayList<>();
            for (Instant t = now.minus(3, ChronoUnit.HOURS); t.isBefore(now); t = t.plus(2, ChronoUnit.MINUTES)) {
                for (Zone z : zs) batch.add(metric(z, clamp(profile(z, t) + noise(4)), t));
            }
            metrics.saveAll(batch);
            log.info("Backfilled {} simulated crowd readings for {}", batch.size(), f.getSlug());
        }
    }

    @Scheduled(fixedDelayString = "${safewave.crowd.tick:5s}", initialDelayString = "5s")
    @Transactional
    public void tick() {
        if (!props.simulatorEnabled()) return;
        Instant now = Instant.now();
        for (Festival f : festivals.findAll()) {
            if (f.getStatus() != FestivalStatus.LIVE) continue;
            List<Zone> zs = zones.findByFestivalIdOrderBySortOrder(f.getId());
            List<CrowdMetric> batch = new ArrayList<>();
            for (Zone z : zs) {
                double target = profile(z, now);
                Surge s = surges.get(z.getId());
                if (s != null) {
                    if (s.until().isBefore(now)) surges.remove(z.getId());
                    else target = s.target();
                }
                double prev = state.getOrDefault(z.getId(), target);
                double next = clamp(prev + (target - prev) * (s != null ? 0.35 : 0.15) + noise(1.5));
                state.put(z.getId(), next);
                batch.add(metric(z, next, now));
            }
            metrics.saveAll(batch);
            realtime.toPublic(f.getId(), "crowd.updated", crowd.current(zs));
        }
    }

    @Scheduled(cron = "0 17 * * * *")
    @Transactional
    public void prune() {
        metrics.deleteOlderThan(Instant.now().minus(7, ChronoUnit.DAYS));
    }

    /** Baseline per zone kind plus slow "set time" waves, offset per zone so the map breathes. */
    private double profile(Zone z, Instant t) {
        double base = switch (z.getKind()) {
            case STAGE -> 58;
            case ENTRANCE -> 45;
            case FOOD -> 50;
            case BEACH -> 35;
            case CHILL -> 30;
            case CAMPING -> 25;
            case SERVICE -> 20;
        };
        double phase = (z.getCode().hashCode() & 0xffff) / 65535.0 * Math.PI * 2;
        double minutes = t.getEpochSecond() / 60.0;
        double wave = Math.sin(minutes / 18.0 * Math.PI * 2 / 3 + phase) * 14 + Math.sin(minutes / 7.0 + phase * 2) * 5;
        return base + wave;
    }

    private CrowdMetric metric(Zone z, double density, Instant at) {
        CrowdMetric m = new CrowdMetric();
        m.setZoneId(z.getId());
        m.setDensityPct((short) Math.round(density));
        m.setPeopleEstimate((int) Math.round(z.getCapacity() * density / 100.0));
        m.setSource(CrowdSource.SIMULATED);
        m.setRecordedAt(at);
        return m;
    }

    private double noise(double amplitude) {
        return (random.nextDouble() * 2 - 1) * amplitude;
    }

    private static double clamp(double v) {
        return Math.max(3, Math.min(98, v));
    }
}
