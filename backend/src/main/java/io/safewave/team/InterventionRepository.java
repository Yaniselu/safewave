package io.safewave.team;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public interface InterventionRepository extends JpaRepository<Intervention, UUID> {
    List<Intervention> findByReportIdAndStatusIn(UUID reportId, List<InterventionStatus> statuses);
    List<Intervention> findByHelpRequestIdAndStatusIn(UUID helpRequestId, List<InterventionStatus> statuses);

    @Query("SELECT i FROM Intervention i WHERE i.member.team.festivalId = :festivalId AND i.status IN :statuses")
    List<Intervention> findActiveForFestival(UUID festivalId, List<InterventionStatus> statuses);

    long countByMemberIdAndStatusIn(UUID memberId, List<InterventionStatus> statuses);

    @EntityGraph(attributePaths = {"member", "member.user", "member.team"})
    @Query("SELECT i FROM Intervention i WHERE i.id = :id")
    java.util.Optional<Intervention> findDetailed(UUID id);

    @EntityGraph(attributePaths = {"member", "member.user", "member.team"})
    @Query("SELECT i FROM Intervention i WHERE i.member.user.id = :userId AND i.status IN :statuses ORDER BY i.assignedAt DESC")
    List<Intervention> findForUser(UUID userId, List<InterventionStatus> statuses);

    @Query("""
            SELECT i.member.team.id, COUNT(i) FROM Intervention i
            WHERE i.member.team.festivalId = :festivalId AND i.status = io.safewave.team.InterventionStatus.COMPLETED AND i.completedAt >= :since
            GROUP BY i.member.team.id
            """)
    List<Object[]> countCompletedByTeam(UUID festivalId, java.time.Instant since);
}
