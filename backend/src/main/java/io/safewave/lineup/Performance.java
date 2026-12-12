package io.safewave.lineup;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "performances")
@Getter
@Setter
public class Performance {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "stage_venue_id", nullable = false)
    private UUID stageVenueId;
    @Column(nullable = false)
    private String artist;
    private String genre;
    private String description;
    /** Current start (after any delay). */
    @Column(name = "starts_at", nullable = false)
    private Instant startsAt;
    @Column(name = "ends_at", nullable = false)
    private Instant endsAt;
    /** Start time as first published, so the app can show how late a set is. */
    @Column(name = "original_starts_at", nullable = false)
    private Instant originalStartsAt;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private PerformanceStatus status = PerformanceStatus.SCHEDULED;
    private String note;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();
}
