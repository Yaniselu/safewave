package io.safewave.festival;

import com.fasterxml.jackson.annotation.JsonRawValue;
import io.safewave.crowd.CrowdService;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class FestivalDtos {
    private FestivalDtos() {}

    public record FestivalSummary(UUID id, String slug, String name, String tagline, String locationName,
                                  Instant startsAt, Instant endsAt, FestivalStatus status) {
        public static FestivalSummary of(Festival f) {
            return new FestivalSummary(f.getId(), f.getSlug(), f.getName(), f.getTagline(), f.getLocationName(),
                    f.getStartsAt(), f.getEndsAt(), f.getStatus());
        }
    }

    public record FestivalDetail(UUID id, String slug, String name, String tagline, String locationName,
                                 Instant startsAt, Instant endsAt, FestivalStatus status, double centerLat,
                                 double centerLng, double defaultZoom, double bearing, String emergencyInfo) {
        public static FestivalDetail of(Festival f) {
            return new FestivalDetail(f.getId(), f.getSlug(), f.getName(), f.getTagline(), f.getLocationName(),
                    f.getStartsAt(), f.getEndsAt(), f.getStatus(), f.getCenterLat(), f.getCenterLng(),
                    f.getDefaultZoom(), f.getBearing(), f.getEmergencyInfo());
        }
    }

    public record ZoneView(UUID id, String code, String name, ZoneKind kind, String description, int capacity,
                           @JsonRawValue String polygon, double centerLat, double centerLng) {
        public static ZoneView of(Zone z) {
            return new ZoneView(z.getId(), z.getCode(), z.getName(), z.getKind(), z.getDescription(), z.getCapacity(),
                    z.getPolygon(), z.getCenterLat(), z.getCenterLng());
        }
    }

    public record VenueView(UUID id, UUID zoneId, VenueKind kind, String name, String description, double lat,
                            double lng, @JsonRawValue String footprint, int heightM, String openHours) {
        public static VenueView of(Venue v) {
            return new VenueView(v.getId(), v.getZoneId(), v.getKind(), v.getName(), v.getDescription(), v.getLat(),
                    v.getLng(), v.getFootprint(), v.getHeightM(), v.getOpenHours());
        }
    }

    /** Open attention items per zone, so the map can pulse zones organizers flagged or AI is watching. */
    public record ZoneAttention(UUID zoneId, int activeReports, boolean flagged) {}

    public record MapBundle(FestivalDetail festival, List<ZoneView> zones, List<VenueView> venues,
                            List<CrowdService.ZoneCrowd> crowd, List<ZoneAttention> attention) {}
}
