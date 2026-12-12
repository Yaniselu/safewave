package io.safewave.ai;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AiInsightRepository extends JpaRepository<AiInsight, UUID> {
    List<AiInsight> findTop50ByFestivalIdAndStatusInOrderByCreatedAtDesc(UUID festivalId, Collection<InsightStatus> statuses);

    @Query("SELECT i FROM AiInsight i WHERE i.festivalId = :festivalId AND i.zoneId = :zoneId AND i.kind = :kind AND i.status = io.safewave.ai.InsightStatus.OPEN AND i.createdAt >= :since ORDER BY i.createdAt DESC")
    List<AiInsight> findOpenRecent(UUID festivalId, UUID zoneId, InsightKind kind, Instant since);

    default Optional<AiInsight> findLatestOpen(UUID festivalId, UUID zoneId, InsightKind kind, Instant since) {
        return findOpenRecent(festivalId, zoneId, kind, since).stream().findFirst();
    }

    long countByFestivalIdAndCreatedAtAfter(UUID festivalId, Instant after);

    long countByFestivalIdAndStatus(UUID festivalId, InsightStatus status);

    @org.springframework.data.jpa.repository.Modifying
    @Query("DELETE FROM AiInsight i WHERE i.festivalId = :festivalId")
    int deleteByFestival(UUID festivalId);
}
