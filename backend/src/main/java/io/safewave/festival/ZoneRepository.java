package io.safewave.festival;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ZoneRepository extends JpaRepository<Zone, UUID> {
    List<Zone> findByFestivalIdOrderBySortOrder(UUID festivalId);
    Optional<Zone> findByFestivalIdAndCode(UUID festivalId, String code);
}
