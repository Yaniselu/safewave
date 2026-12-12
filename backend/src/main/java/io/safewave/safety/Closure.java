package io.safewave.safety;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.ColumnTransformer;

import java.time.Instant;
import java.util.UUID;

/** A zone or a walkway segment closed by organizers. Navigation in the app routes around it. */
@Entity
@Table(name = "closures")
@Getter
@Setter
public class Closure {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "zone_id")
    private UUID zoneId;
    /** [[lng, lat], [lng, lat], ...] when a walkway segment is closed. */
    @Column(columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String path;
    @Column(nullable = false)
    private String reason;
    @Column(name = "created_by")
    private UUID createdBy;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
    @Column(name = "ended_at")
    private Instant endedAt;
}
