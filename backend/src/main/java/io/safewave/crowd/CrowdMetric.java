package io.safewave.crowd;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "crowd_metrics")
@Getter
@Setter
public class CrowdMetric {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "zone_id", nullable = false)
    private UUID zoneId;
    @Column(name = "density_pct", nullable = false)
    private short densityPct;
    @Column(name = "people_estimate", nullable = false)
    private int peopleEstimate;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private CrowdSource source;
    @Column(name = "recorded_at", nullable = false)
    private Instant recordedAt = Instant.now();
}
