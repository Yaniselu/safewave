package io.safewave.crowd;

import io.safewave.festival.Zone;
import io.safewave.festival.ZoneDirectory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Short-term crowd forecast: a least-squares trend over the last 12 minutes of readings,
 * projected 15 minutes ahead. Deliberately simple and explainable.
 */
@Service
public class CrowdForecastService {
    public static final int HORIZON_MIN = 15;
    public static final String METHOD = "Linear trend of the last 12 min of sensor readings, projected 15 min ahead";

    private final CrowdMetricRepository metrics;
    private final ZoneDirectory zones;

    public CrowdForecastService(CrowdMetricRepository metrics, ZoneDirectory zones) {
        this.metrics = metrics;
        this.zones = zones;
    }

    public record ZoneForecast(UUID zoneId, String zoneName, int densityPct, int projectedPct, double slopePerMin,
                               CrowdLevel projectedLevel, int riskScore, int samples) {}

    @Transactional(readOnly = true)
    public List<ZoneForecast> forecast(UUID festivalId, Map<UUID, Integer> activeReportsByZone) {
        List<Zone> zs = zones.zones(festivalId);
        if (zs.isEmpty()) return List.of();
        Instant since = Instant.now().minus(12, ChronoUnit.MINUTES);
        Map<UUID, List<CrowdMetric>> byZone = metrics.findByZoneIdInAndRecordedAtAfterOrderByRecordedAt(
                zs.stream().map(Zone::getId).toList(), since).stream().collect(Collectors.groupingBy(CrowdMetric::getZoneId));
        List<ZoneForecast> out = new ArrayList<>();
        for (Zone z : zs) {
            List<CrowdMetric> pts = byZone.getOrDefault(z.getId(), List.of());
            if (pts.isEmpty()) {
                out.add(new ZoneForecast(z.getId(), z.getName(), 0, 0, 0, CrowdLevel.LOW, 0, 0));
                continue;
            }
            double slope = slopePerMinute(pts);
            int current = pts.getLast().getDensityPct();
            int projected = (int) Math.round(Math.clamp(current + slope * HORIZON_MIN, 0, 100));
            int active = Math.min(5, activeReportsByZone.getOrDefault(z.getId(), 0));
            int risk = (int) Math.round(Math.clamp(0.55 * projected + 0.30 * current + 4 * active, 0, 100));
            out.add(new ZoneForecast(z.getId(), z.getName(), current, projected, Math.round(slope * 100) / 100.0,
                    CrowdLevel.of(projected), risk, pts.size()));
        }
        return out;
    }

    static double slopePerMinute(List<CrowdMetric> pts) {
        if (pts.size() < 3) return 0;
        long t0 = pts.getFirst().getRecordedAt().getEpochSecond();
        double n = pts.size(), sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (CrowdMetric m : pts) {
            double x = (m.getRecordedAt().getEpochSecond() - t0) / 60.0, y = m.getDensityPct();
            sx += x; sy += y; sxx += x * x; sxy += x * y;
        }
        double den = n * sxx - sx * sx;
        return den == 0 ? 0 : (n * sxy - sx * sy) / den;
    }
}
