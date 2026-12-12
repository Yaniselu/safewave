package io.safewave.help;

import io.safewave.common.Priority;
import io.safewave.team.MemberRef;
import io.safewave.team.TeamKind;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

public final class HelpDtos {
    private HelpDtos() {}

    public record CreateRequest(@NotNull HelpKind kind, @Size(max = 500) String description, UUID zoneId,
                                Boolean shareLocation, Double lat, Double lng, TeamKind requestedTeam) {}

    /** What the participant sees: status and which team is coming, never staff personal data. */
    public record MyHelpRequest(UUID id, UUID festivalId, HelpKind kind, String kindLabel, String description, UUID zoneId,
                                String zoneName, boolean locationShared, HelpStatus status, String assignedTeam,
                                String resolutionNote, Instant createdAt, Instant updatedAt, TeamKind requestedTeam) {}

    public record OpsHelpRequest(UUID id, UUID festivalId, HelpKind kind, String kindLabel, String description, UUID zoneId,
                                 String zoneName, boolean locationShared, Double lat, Double lng, HelpStatus status,
                                 Priority priority, UUID assignedTeamId, String assignedTeam, MemberRef assignee,
                                 String requesterName, String resolutionNote, boolean demoData, Instant createdAt,
                                 Instant updatedAt, Instant resolvedAt, TeamKind requestedTeam, boolean requesterVerified) {}

    public record AssignRequest(UUID teamId, UUID memberId) {}

    public record ResolveRequest(@Size(max = 500) String note) {}

    public record MessageRequest(@NotBlank @Size(max = 500) String message) {}
}
