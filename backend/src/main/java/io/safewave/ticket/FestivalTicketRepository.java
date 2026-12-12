package io.safewave.ticket;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface FestivalTicketRepository extends JpaRepository<FestivalTicket, UUID> {
    Optional<FestivalTicket> findByFestivalIdAndCodeHash(UUID festivalId, String codeHash);

    boolean existsByFestivalIdAndCodeHash(UUID festivalId, String codeHash);

    boolean existsByFestivalIdAndUserId(UUID festivalId, UUID userId);

    List<FestivalTicket> findByUserIdOrderByClaimedAtDesc(UUID userId);

    long countByFestivalId(UUID festivalId);

    long countByFestivalIdAndUserIdIsNotNull(UUID festivalId);

    @Query("SELECT DISTINCT t.userId FROM FestivalTicket t WHERE t.festivalId = :festivalId AND t.userId IN :userIds")
    Set<UUID> findVerifiedUsers(UUID festivalId, Collection<UUID> userIds);
}
