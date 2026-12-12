package io.safewave.crowd;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface CrowdMetricRepository extends JpaRepository<CrowdMetric, Long> {

    /** Latest metric per zone. */
    @Query(value = """
            SELECT DISTINCT ON (zone_id) * FROM crowd_metrics
            WHERE zone_id IN (:zoneIds)
            ORDER BY zone_id, recorded_at DESC
            """, nativeQuery = true)
    List<CrowdMetric> findLatestForZones(Collection<UUID> zoneIds);

    List<CrowdMetric> findByZoneIdInAndRecordedAtAfterOrderByRecordedAt(Collection<UUID> zoneIds, Instant after);

    @Modifying
    @Query("DELETE FROM CrowdMetric m WHERE m.recordedAt < :before")
    int deleteOlderThan(Instant before);
}
