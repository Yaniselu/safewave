package io.safewave.report;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface ReportEventRepository extends JpaRepository<ReportEvent, Long> {
    List<ReportEvent> findByReportIdOrderByCreatedAtAsc(UUID reportId);
    List<ReportEvent> findByReportIdAndInternalFalseOrderByCreatedAtAsc(UUID reportId);

    @org.springframework.data.jpa.repository.Query("""
            SELECT e FROM ReportEvent e WHERE e.reportId IN (SELECT r.id FROM Report r WHERE r.festivalId = :festivalId)
              AND e.createdAt >= :since AND e.kind IN :kinds ORDER BY e.createdAt DESC
            """)
    List<ReportEvent> findRecentForFestival(UUID festivalId, java.time.Instant since, java.util.Collection<ReportEventKind> kinds,
                                            org.springframework.data.domain.Pageable page);

    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("DELETE FROM ReportEvent e WHERE e.reportId IN (SELECT r.id FROM Report r WHERE r.festivalId = :festivalId)")
    int deleteByFestival(UUID festivalId);
}
