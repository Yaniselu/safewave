package io.safewave.team;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TeamMemberRepository extends JpaRepository<TeamMember, UUID> {

    @Query("SELECT COUNT(m) > 0 FROM TeamMember m WHERE m.user.id = :userId AND m.team.festivalId = :festivalId")
    boolean isMemberOfFestival(UUID userId, UUID festivalId);

    @EntityGraph(attributePaths = {"team", "user"})
    @Query("SELECT m FROM TeamMember m WHERE m.team.festivalId = :festivalId ORDER BY m.team.name, m.user.displayName")
    List<TeamMember> findByFestival(UUID festivalId);

    @EntityGraph(attributePaths = {"team", "user"})
    @Query("SELECT m FROM TeamMember m JOIN FETCH m.team WHERE m.user.id = :userId AND m.team.festivalId = :festivalId")
    List<TeamMember> findByUserAndFestival(UUID userId, UUID festivalId);

    @Query("SELECT DISTINCT m.team.festivalId FROM TeamMember m WHERE m.user.id = :userId")
    List<UUID> findFestivalIdsForUser(UUID userId);

    @EntityGraph(attributePaths = {"team", "user"})
    Optional<TeamMember> findWithTeamAndUserById(UUID id);
}
