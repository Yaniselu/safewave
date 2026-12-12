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
    /** Festival-wide status line shown in the app, e.g. "Gates open 30 min late". */
    private String notice;
    @Column(name = "notice_level")
    private String noticeLevel;
    @Column(name = "evacuation_active", nullable = false)
    private boolean evacuationActive;
    @Column(name = "evacuation_message")
    private String evacuationMessage;
    @Column(name = "evacuation_started_at")
    private Instant evacuationStartedAt;
    /** Hash of the demo site layout (zones and venues) last applied to this festival. */
    private String layoutVersion;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
