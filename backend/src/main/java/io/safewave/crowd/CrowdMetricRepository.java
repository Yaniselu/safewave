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

    /** Average and peak density per zone in fixed time buckets, aggregated in the database. */
    @Query(value = """
            SELECT zone_id, CAST(FLOOR(EXTRACT(EPOCH FROM recorded_at) / :bucket) * :bucket AS BIGINT) AS b,
                   AVG(density_pct), MAX(density_pct)
            FROM crowd_metrics WHERE zone_id IN (:zoneIds) AND recorded_at > :after
            GROUP BY 1, 2 ORDER BY 2
            """, nativeQuery = true)
    List<Object[]> bucketed(Collection<UUID> zoneIds, Instant after, long bucket);

    @Query(value = "SELECT MIN(recorded_at) FROM crowd_metrics WHERE zone_id IN (:zoneIds)", nativeQuery = true)
    Instant firstReading(Collection<UUID> zoneIds);

    @Modifying
    @Query("DELETE FROM CrowdMetric m WHERE m.recordedAt < :before")
    int deleteOlderThan(Instant before);
}
