package io.safewave.festival;

import io.safewave.common.Geo;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/** Cached zone lookups (zones change rarely; the cache is cleared when the demo is reseeded). */
@Component
public class ZoneDirectory {
    private final ZoneRepository zones;
    private final Map<UUID, List<Zone>> byFestival = new ConcurrentHashMap<>();
    private final Map<UUID, List<double[]>> rings = new ConcurrentHashMap<>();

    public ZoneDirectory(ZoneRepository zones) { this.zones = zones; }

    public List<Zone> zones(UUID festivalId) {
        return byFestival.computeIfAbsent(festivalId, zones::findByFestivalIdOrderBySortOrder);
    }

    public Optional<Zone> find(UUID festivalId, UUID zoneId) {
        if (zoneId == null) return Optional.empty();
        return zones(festivalId).stream().filter(z -> z.getId().equals(zoneId)).findFirst();
    }

    public String name(UUID festivalId, UUID zoneId) {
        return find(festivalId, zoneId).map(Zone::getName).orElse(null);
    }

    public Map<UUID, Zone> map(UUID festivalId) {
        Map<UUID, Zone> m = new LinkedHashMap<>();
        zones(festivalId).forEach(z -> m.put(z.getId(), z));
        return m;
    }

    /** The zone containing a point; the smallest match wins when zones overlap. */
    public Optional<Zone> locate(UUID festivalId, double lat, double lng) {
        return zones(festivalId).stream()
                .filter(z -> Geo.contains(rings.computeIfAbsent(z.getId(), k -> Geo.ring(z.getPolygon())), lat, lng))
                .min(Comparator.comparingInt(Zone::getCapacity));
    }

    /** True if the point is within ~1.5 km of the festival centre. */
    public boolean nearFestival(Festival f, double lat, double lng) {
        return Geo.metres(f.getCenterLat(), f.getCenterLng(), lat, lng) < 1500;
    }

    public void evict() {
        byFestival.clear();
        rings.clear();
    }
}
