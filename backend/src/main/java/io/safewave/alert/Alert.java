package io.safewave.alert;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "alerts")
@Getter
@Setter
public class Alert {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "zone_id")
    private UUID zoneId;
    @Column(nullable = false)
    private String title;
    @Column(nullable = false)
    private String message;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private AlertPriority priority;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private AlertSource source = AlertSource.MANUAL;
    @Column(name = "created_by")
    private UUID createdBy;
    @Column(name = "published_at", nullable = false)
    private Instant publishedAt = Instant.now();
    @Column(name = "expires_at")
    private Instant expiresAt;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    public boolean isActive(Instant now) {
        return expiresAt == null || expiresAt.isAfter(now);
    }
}
