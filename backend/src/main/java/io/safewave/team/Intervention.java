package io.safewave.team;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A staff member dispatched to a report or help request. */
@Entity
@Table(name = "interventions")
@Getter
@Setter
public class Intervention {
    @Id
    private UUID id = UUID.randomUUID();
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "team_member_id")
    private TeamMember member;
    @Column(name = "report_id")
    private UUID reportId;
    @Column(name = "help_request_id")
    private UUID helpRequestId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private InterventionStatus status = InterventionStatus.ASSIGNED;
    @Column(name = "assigned_by")
    private UUID assignedBy;
    @Column(name = "assigned_at", nullable = false)
    private Instant assignedAt = Instant.now();
    @Column(name = "completed_at")
    private Instant completedAt;
}
