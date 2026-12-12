package io.safewave.alert;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface AlertRepository extends JpaRepository<Alert, UUID> {
    List<Alert> findTop100ByFestivalIdOrderByPublishedAtDesc(UUID festivalId);

    @Query("SELECT a FROM Alert a WHERE a.festivalId = :festivalId AND (a.expiresAt IS NULL OR a.expiresAt > :now) ORDER BY a.publishedAt DESC")
    List<Alert> findActive(UUID festivalId, Instant now);

    List<Alert> findByExpiresAtGreaterThanAndExpiresAtLessThanEqual(Instant after, Instant upTo);

    long countByFestivalIdAndPublishedAtAfter(UUID festivalId, Instant after);
}
