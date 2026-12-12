package io.safewave.festival;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface FestivalRepository extends JpaRepository<Festival, UUID> {
    Optional<Festival> findBySlug(String slug);

    java.util.List<Festival> findByStatus(FestivalStatus status);
}
