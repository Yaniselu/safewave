package io.safewave.report;

import io.safewave.common.Priority;
import io.safewave.team.TeamMember;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "reports")
@Getter
@Setter
public class Report {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "zone_id")
    private UUID zoneId;
    @Column(name = "reporter_id", nullable = false)
    private UUID reporterId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ReportCategory category;
    private String description;
    @Column(name = "photo_file_id")
    private UUID photoFileId;
    private Double lat;
    private Double lng;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ReportStatus status = ReportStatus.OPEN;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Priority priority = Priority.MEDIUM;

    @Enumerated(EnumType.STRING)
    @Column(name = "ai_status", nullable = false)
    private AiStatus aiStatus = AiStatus.PENDING;
    @Enumerated(EnumType.STRING)
    @Column(name = "ai_category")
    private ReportCategory aiCategory;
    @Enumerated(EnumType.STRING)
    @Column(name = "ai_priority")
    private Priority aiPriority;
    @Column(name = "ai_confidence")
    private BigDecimal aiConfidence;
    @Column(name = "ai_reasoning")
    private String aiReasoning;
    @Column(name = "ai_provider")
    private String aiProvider;
    @Column(name = "ai_analyzed_at")
    private Instant aiAnalyzedAt;
    @Column(name = "duplicate_of_id")
    private UUID duplicateOfId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "assignee_id")
    private TeamMember assignee;

    @Column(name = "demo_data", nullable = false)
    private boolean demoData;
    @Column(name = "resolved_at")
    private Instant resolvedAt;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @PreUpdate
    void touch() { updatedAt = Instant.now(); }
}
