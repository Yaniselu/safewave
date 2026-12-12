package io.safewave.report;

import io.safewave.common.Priority;
import io.safewave.team.MemberRef;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class ReportDtos {
    private ReportDtos() {}

    /** Timeline entry. Participants only ever receive public entries. */
    public record EventView(Long id, ReportEventKind kind, String message, boolean internal, String actor, Instant createdAt) {}

    public record MyReport(UUID id, UUID festivalId, ReportCategory category, String categoryLabel, String description,
                           UUID zoneId, String zoneName, ReportStatus status, String photoUrl, Instant createdAt,
                           Instant updatedAt, List<EventView> updates) {}

    public record AiView(AiStatus status, ReportCategory category, Priority priority, BigDecimal confidence,
                         String reasoning, String provider, Instant analyzedAt) {}

    public record OpsReport(UUID id, UUID festivalId, UUID zoneId, String zoneName, ReportCategory category,
                            String categoryLabel, String description, String photoUrl, Double lat, Double lng,
                            ReportStatus status, Priority priority, Priority effectivePriority, AiView ai,
                            UUID duplicateOfId, long duplicateCount, MemberRef assignee, String reporterName,
                            boolean demoData, Instant createdAt, Instant updatedAt, Instant resolvedAt) {}

    public record OpsReportDetail(OpsReport report, List<EventView> events, List<OpsReport> similar,
                                  List<OpsReport> duplicates) {}

    public record UpdateRequest(ReportStatus status, Priority priority) {}

    public record AssignRequest(@NotNull UUID memberId) {}

    public record MessageRequest(@NotBlank @Size(max = 500) String message) {}
}
