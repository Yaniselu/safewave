package io.safewave.report;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface ReportRepository extends JpaRepository<Report, UUID>, JpaSpecificationExecutor<Report> {

    Page<Report> findByReporterIdOrderByCreatedAtDesc(UUID reporterId, Pageable pageable);

    @EntityGraph(attributePaths = {"assignee", "assignee.user", "assignee.team"})
    @Query("SELECT r FROM Report r WHERE r.id = :id")
    java.util.Optional<Report> findDetailed(UUID id);

    /** Candidates for duplicate detection: same festival, recent, still active. */
    @Query("""
            SELECT r FROM Report r
            WHERE r.festivalId = :festivalId AND r.id <> :excludeId
              AND r.createdAt >= :since AND r.status IN :statuses
            ORDER BY r.createdAt DESC
            """)
    List<Report> findRecentActive(UUID festivalId, UUID excludeId, Instant since, Collection<ReportStatus> statuses);

    @Query("SELECT r FROM Report r WHERE r.festivalId = :festivalId AND r.zoneId = :zoneId AND r.createdAt >= :since ORDER BY r.createdAt DESC")
    List<Report> findByZoneSince(UUID festivalId, UUID zoneId, Instant since);

    @Query("SELECT r FROM Report r WHERE r.festivalId = :festivalId AND r.createdAt >= :since ORDER BY r.createdAt DESC")
    List<Report> findByFestivalSince(UUID festivalId, Instant since);

    long countByFestivalId(UUID festivalId);

    long countByFestivalIdAndStatusIn(UUID festivalId, Collection<ReportStatus> statuses);

    @Query("SELECT r.category, COUNT(r) FROM Report r WHERE r.festivalId = :festivalId GROUP BY r.category")
    List<Object[]> countByCategory(UUID festivalId);

    @Query("SELECT r.zoneId, COUNT(r) FROM Report r WHERE r.festivalId = :festivalId AND r.zoneId IS NOT NULL GROUP BY r.zoneId")
    List<Object[]> countByZone(UUID festivalId);

    @Query("SELECT r.zoneId, COUNT(r) FROM Report r WHERE r.festivalId = :festivalId AND r.zoneId IS NOT NULL AND r.status IN :statuses GROUP BY r.zoneId")
    List<Object[]> countActiveByZone(UUID festivalId, Collection<ReportStatus> statuses);

    @Query(value = """
            SELECT AVG(EXTRACT(EPOCH FROM (resolved_at - created_at))) FROM reports
            WHERE festival_id = :festivalId AND resolved_at IS NOT NULL
            """, nativeQuery = true)
    Double averageResolutionSeconds(UUID festivalId);

    long countByFestivalIdAndDuplicateOfIdIsNotNull(UUID festivalId);

    @Modifying
    @Query("UPDATE Report r SET r.lat = NULL, r.lng = NULL WHERE r.resolvedAt < :before AND r.lat IS NOT NULL")
    int purgeLocationsResolvedBefore(Instant before);

    long countByDuplicateOfId(UUID id);

    List<Report> findByDuplicateOfIdOrderByCreatedAtDesc(UUID id);

    @Query("SELECT r.duplicateOfId, COUNT(r) FROM Report r WHERE r.duplicateOfId IN :ids GROUP BY r.duplicateOfId")
    List<Object[]> countDuplicatesFor(Collection<UUID> ids);

    @EntityGraph(attributePaths = {"assignee", "assignee.user", "assignee.team"})
    @Query("SELECT r FROM Report r WHERE r.festivalId = :festivalId AND r.createdAt >= :since ORDER BY r.createdAt DESC")
    List<Report> findForOps(UUID festivalId, Instant since);

    @Modifying
    @Query("DELETE FROM Report r WHERE r.festivalId = :festivalId")
    int deleteByFestival(UUID festivalId);

    @Query(value = """
            SELECT COALESCE(ai_category, category) AS cat, COUNT(*), AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)))
            FROM reports WHERE festival_id = :festivalId AND resolved_at IS NOT NULL AND status = 'RESOLVED'
            GROUP BY 1
            """, nativeQuery = true)
    List<Object[]> resolutionByCategory(UUID festivalId);

    long countByFestivalIdAndAiStatus(UUID festivalId, AiStatus status);

    @Query("SELECT COUNT(r) FROM Report r WHERE r.festivalId = :festivalId AND r.aiCategory IS NOT NULL AND r.aiCategory = r.category")
    long countAiAgreement(UUID festivalId);

    @Query("SELECT COUNT(r) FROM Report r WHERE r.festivalId = :festivalId AND r.aiCategory IS NOT NULL AND r.aiCategory <> r.category")
    long countAiReclassified(UUID festivalId);

    @Query("SELECT AVG(r.aiConfidence) FROM Report r WHERE r.festivalId = :festivalId AND r.aiConfidence IS NOT NULL")
    Double averageAiConfidence(UUID festivalId);
}
