package io.safewave.crowd;

import io.safewave.festival.Zone;
import io.safewave.festival.ZoneRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class CrowdService {
    private final CrowdMetricRepository metrics;
    private final ZoneRepository zones;

    public CrowdService(CrowdMetricRepository metrics, ZoneRepository zones) {
        this.metrics = metrics;
        this.zones = zones;
    }

    public record ZoneCrowd(UUID zoneId, int densityPct, CrowdLevel level, int peopleEstimate, int capacity,
                            int trend, CrowdSource source, Instant recordedAt) {}

    public record TrendPoint(Instant at, int densityPct) {}

    @Transactional(readOnly = true)
    public List<ZoneCrowd> current(UUID festivalId) {
        List<Zone> zs = zones.findByFestivalIdOrderBySortOrder(festivalId);
        return current(zs);
    }

    @Transactional(readOnly = true)
    public List<ZoneCrowd> current(List<Zone> zs) {
        if (zs.isEmpty()) return List.of();
        Map<UUID, Zone> byId = zs.stream().collect(Collectors.toMap(Zone::getId, z -> z));
        Map<UUID, CrowdMetric> latest = metrics.findLatestForZones(byId.keySet()).stream()
                .collect(Collectors.toMap(CrowdMetric::getZoneId, m -> m));
        // Trend: compare with the reading ~5 minutes ago.
        Instant since = Instant.now().minus(6, ChronoUnit.MINUTES);
        Map<UUID, List<CrowdMetric>> recent = metrics.findByZoneIdInAndRecordedAtAfterOrderByRecordedAt(byId.keySet(), since)
                .stream().collect(Collectors.groupingBy(CrowdMetric::getZoneId));
        List<ZoneCrowd> out = new ArrayList<>();
        for (Zone z : zs) {
            CrowdMetric m = latest.get(z.getId());
            if (m == null) {
                out.add(new ZoneCrowd(z.getId(), 0, CrowdLevel.LOW, 0, z.getCapacity(), 0, CrowdSource.SIMULATED, null));
                continue;
            }
            List<CrowdMetric> r = recent.getOrDefault(z.getId(), List.of());
            int trend = r.isEmpty() ? 0 : m.getDensityPct() - r.get(0).getDensityPct();
            out.add(new ZoneCrowd(z.getId(), m.getDensityPct(), CrowdLevel.of(m.getDensityPct()), m.getPeopleEstimate(),
                    z.getCapacity(), trend, m.getSource(), m.getRecordedAt()));
        }
        return out;
    }

    /** Average density per zone in fixed buckets, for trend charts. */
    @Transactional(readOnly = true)
    public Map<UUID, List<TrendPoint>> trends(UUID festivalId, Instant since, long bucketSeconds) {
        List<Zone> zs = zones.findByFestivalIdOrderBySortOrder(festivalId);
        if (zs.isEmpty()) return Map.of();
        List<UUID> ids = zs.stream().map(Zone::getId).toList();
        Map<UUID, List<TrendPoint>> out = new LinkedHashMap<>();
        Map<UUID, TreeMap<Long, int[]>> acc = new HashMap<>();
        for (CrowdMetric m : metrics.findByZoneIdInAndRecordedAtAfterOrderByRecordedAt(ids, since)) {
            long bucket = m.getRecordedAt().getEpochSecond() / bucketSeconds * bucketSeconds;
            int[] sumCount = acc.computeIfAbsent(m.getZoneId(), k -> new TreeMap<>()).computeIfAbsent(bucket, k -> new int[2]);
            sumCount[0] += m.getDensityPct();
            sumCount[1]++;
        }
        for (UUID id : ids) {
            List<TrendPoint> pts = new ArrayList<>();
            acc.getOrDefault(id, new TreeMap<>()).forEach((b, sc) -> pts.add(new TrendPoint(Instant.ofEpochSecond(b), sc[0] / sc[1])));
            out.put(id, pts);
        }
        return out;
    }
}
