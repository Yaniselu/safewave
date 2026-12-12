package io.safewave.team;

import io.safewave.common.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Assigns staff to reports and help requests and keeps their availability consistent. */
@Service
public class DispatchService {
    public static final List<InterventionStatus> ACTIVE = List.of(InterventionStatus.ASSIGNED, InterventionStatus.EN_ROUTE, InterventionStatus.ON_SITE);

    private final InterventionRepository interventions;
    private final TeamMemberRepository members;

    public DispatchService(InterventionRepository interventions, TeamMemberRepository members) {
        this.interventions = interventions;
        this.members = members;
    }

    /** Loads a staff member and checks they belong to the festival. */
    public TeamMember requireMember(UUID memberId, UUID festivalId) {
        TeamMember m = members.findWithTeamAndUserById(memberId).orElseThrow(() -> ApiException.notFound("Team member"));
        if (!m.getTeam().getFestivalId().equals(festivalId)) throw ApiException.notFound("Team member");
        if (m.getStatus() == MemberStatus.OFF_DUTY) throw ApiException.conflict(m.getUser().getDisplayName() + " is off duty");
        return m;
    }

    @Transactional
    public Intervention dispatch(TeamMember member, UUID reportId, UUID helpRequestId, UUID assignedBy) {
        // Re-assigning replaces the previous active intervention on the same target.
        List<Intervention> existing = reportId != null
                ? interventions.findByReportIdAndStatusIn(reportId, ACTIVE)
                : interventions.findByHelpRequestIdAndStatusIn(helpRequestId, ACTIVE);
        for (Intervention i : existing) {
            if (i.getMember().getId().equals(member.getId())) return i;
            close(i, InterventionStatus.CANCELLED);
        }
        Intervention i = new Intervention();
        i.setMember(member);
        i.setReportId(reportId);
        i.setHelpRequestId(helpRequestId);
        i.setAssignedBy(assignedBy);
        interventions.save(i);
        member.setStatus(MemberStatus.BUSY);
        return i;
    }

    @Transactional
    public void completeAll(UUID reportId, UUID helpRequestId) {
        List<Intervention> active = reportId != null
                ? interventions.findByReportIdAndStatusIn(reportId, ACTIVE)
                : interventions.findByHelpRequestIdAndStatusIn(helpRequestId, ACTIVE);
        active.forEach(i -> close(i, InterventionStatus.COMPLETED));
    }

    @Transactional
    public void close(Intervention i, InterventionStatus status) {
        i.setStatus(status);
        i.setCompletedAt(Instant.now());
        interventions.flush();
        TeamMember m = i.getMember();
        boolean stillBusy = interventions.countByMemberIdAndStatusIn(m.getId(), ACTIVE) > 0;
        if (!stillBusy && m.getStatus() == MemberStatus.BUSY) m.setStatus(MemberStatus.AVAILABLE);
    }
}
