package io.safewave.help;

import io.safewave.team.TeamKind;

import io.safewave.common.Priority;
import io.safewave.team.Team;
import io.safewave.team.TeamMember;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "help_requests")
@Getter
@Setter
public class HelpRequest {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "requester_id", nullable = false)
    private UUID requesterId;
    @Column(name = "zone_id")
    private UUID zoneId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private HelpKind kind;
    /** Who the participant asked for. Never COMMAND. */
    @Enumerated(EnumType.STRING)
    @Column(name = "requested_team")
    private TeamKind requestedTeam;
    private String description;
    @Column(name = "location_consent", nullable = false)
    private boolean locationConsent;
    private Double lat;
    private Double lng;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private HelpStatus status = HelpStatus.RECEIVED;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Priority priority = Priority.HIGH;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "assigned_team_id")
    private Team assignedTeam;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "assignee_id")
    private TeamMember assignee;
    @Column(name = "resolution_note")
    private String resolutionNote;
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

    /** The team a kind of request usually needs, when the participant did not choose. */
    public static TeamKind defaultTeam(HelpKind kind) {
        return switch (kind) {
            case UNWELL, INJURY -> TeamKind.MEDICAL;
            case UNSAFE, LOST_PERSON -> TeamKind.SECURITY;
            case ACCESSIBILITY -> TeamKind.OPERATIONS;
            case OTHER -> TeamKind.INFO;
        };
    }
}
