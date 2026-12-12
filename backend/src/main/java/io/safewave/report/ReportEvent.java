package io.safewave.report;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "report_events")
@Getter
@Setter
public class ReportEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "report_id", nullable = false)
    private UUID reportId;
    @Column(name = "actor_id")
    private UUID actorId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ReportEventKind kind;
    private String message;
    /** Internal events are visible to organizers only. */
    @Column(nullable = false)
    private boolean internal = true;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    public static ReportEvent of(UUID reportId, UUID actorId, ReportEventKind kind, String message, boolean internal) {
        ReportEvent e = new ReportEvent();
        e.reportId = reportId;
        e.actorId = actorId;
        e.kind = kind;
        e.message = message;
        e.internal = internal;
        return e;
    }
}
