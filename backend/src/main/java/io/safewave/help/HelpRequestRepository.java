package io.safewave.help;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface HelpRequestRepository extends JpaRepository<HelpRequest, UUID> {

    Page<HelpRequest> findByRequesterIdOrderByCreatedAtDesc(UUID requesterId, Pageable pageable);

    @EntityGraph(attributePaths = {"assignee", "assignee.user", "assignee.team", "assignedTeam"})
    @Query("SELECT h FROM HelpRequest h WHERE h.id = :id")
    Optional<HelpRequest> findDetailed(UUID id);

    @EntityGraph(attributePaths = {"assignee", "assignee.user", "assignee.team", "assignedTeam"})
    @Query("SELECT h FROM HelpRequest h WHERE h.festivalId = :festivalId AND h.status IN :statuses ORDER BY h.createdAt DESC")
    List<HelpRequest> findForFestival(UUID festivalId, Collection<HelpStatus> statuses);

    long countByFestivalId(UUID festivalId);

    long countByFestivalIdAndStatusIn(UUID festivalId, Collection<HelpStatus> statuses);

    @Query("SELECT h FROM HelpRequest h WHERE h.festivalId = :festivalId AND h.createdAt >= :since")
    List<HelpRequest> findByFestivalSince(UUID festivalId, Instant since);

    @Modifying
    @Query("UPDATE HelpRequest h SET h.lat = NULL, h.lng = NULL WHERE h.resolvedAt < :before AND h.lat IS NOT NULL")
    int purgeLocationsResolvedBefore(Instant before);
}
