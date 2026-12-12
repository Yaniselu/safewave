package io.safewave.ai;

import io.safewave.common.Priority;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.ColumnTransformer;

import java.time.Instant;
import java.util.UUID;

/** An advisory AI finding for organizers, always stored with the evidence behind it. */
@Entity
@Table(name = "ai_insights")
@Getter
@Setter
public class AiInsight {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "zone_id")
    private UUID zoneId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private InsightKind kind;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Priority severity;
    @Column(nullable = false)
    private String title;
    @Column(nullable = false)
    private String summary;
    private String recommendation;
    /** JSON object listing the data points the insight is based on. */
    @Column(nullable = false, columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String evidence;
    @Column(nullable = false)
    private String provider;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private InsightStatus status = InsightStatus.OPEN;
    @Column(name = "acknowledged_by")
    private UUID acknowledgedBy;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @PreUpdate
    void touch() { updatedAt = Instant.now(); }
}
