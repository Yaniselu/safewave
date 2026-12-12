package io.safewave.lineup;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface PerformanceRepository extends JpaRepository<Performance, UUID> {
    List<Performance> findByFestivalIdOrderByStartsAt(UUID festivalId);
    List<Performance> findByStageVenueIdOrderByStartsAt(UUID stageVenueId);
    long countByFestivalId(UUID festivalId);
}
