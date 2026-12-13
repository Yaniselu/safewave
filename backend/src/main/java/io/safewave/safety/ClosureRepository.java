package io.safewave.safety;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface ClosureRepository extends JpaRepository<Closure, UUID> {
    List<Closure> findByFestivalIdAndEndedAtIsNullOrderByCreatedAt(UUID festivalId);

    List<Closure> findTop200ByFestivalIdOrderByCreatedAtDesc(UUID festivalId);
}
