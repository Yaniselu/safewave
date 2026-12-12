package io.safewave.festival;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "festivals")
@Getter
@Setter
public class Festival {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(nullable = false, unique = true)
    private String slug;
    @Column(nullable = false)
    private String name;
    private String tagline;
    @Column(name = "location_name", nullable = false)
    private String locationName;
    @Column(name = "starts_at", nullable = false)
    private Instant startsAt;
    @Column(name = "ends_at", nullable = false)
    private Instant endsAt;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private FestivalStatus status;
    @Column(name = "center_lat", nullable = false)
    private double centerLat;
    @Column(name = "center_lng", nullable = false)
    private double centerLng;
    @Column(name = "default_zoom", nullable = false)
    private double defaultZoom = 16;
    @Column(nullable = false)
    private double bearing;
    @Column(name = "emergency_info", nullable = false)
    private String emergencyInfo;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
