package io.safewave.security;

import io.safewave.common.ApiException;
import io.safewave.team.TeamKind;
import io.safewave.team.TeamMember;
import io.safewave.team.TeamMemberRepository;
import io.safewave.user.Role;
import org.springframework.stereotype.Service;

import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Festival-scoped authorization: organizers only act on festivals they are staffed on. */
@Service
public class AccessService {
    private final TeamMemberRepository members;

    public AccessService(TeamMemberRepository members) { this.members = members; }

    public boolean hasOpsAccess(AuthUser user, UUID festivalId) {
        if (user.role() == Role.ADMIN) return true;
        if (!user.isOrganizer()) return false;
        return members.isMemberOfFestival(user.id(), festivalId);
    }

    public void requireOpsAccess(AuthUser user, UUID festivalId) {
        if (!hasOpsAccess(user, festivalId)) throw ApiException.forbidden();
    }

    /**
     * What this staff member may see on this festival. Admins, managers and members of the Command
     * Center team see everything ("management"); other staff only see their own team's work.
     */
    public OpsScope scope(AuthUser user, UUID festivalId) {
        OpsScope s = scopeOrNull(user, festivalId);
        if (s == null) throw ApiException.forbidden();
        return s;
    }

    public OpsScope scopeOrNull(AuthUser user, UUID festivalId) {
        if (user.role() == Role.ADMIN) return OpsScope.everything(user.id());
        if (!user.isOrganizer()) return null;
        List<TeamMember> mine = members.findByUserAndFestival(user.id(), festivalId);
        if (mine.isEmpty()) return null;
        if (user.atLeast(Role.MANAGER)) return OpsScope.everything(user.id());
        Set<TeamKind> kinds = EnumSet.noneOf(TeamKind.class);
        for (TeamMember m : mine) kinds.add(m.getTeam().getKind());
        if (kinds.contains(TeamKind.COMMAND)) return OpsScope.everything(user.id());
        return new OpsScope(user.id(), false, kinds);
    }

    /** Festival-wide views (analytics, feedback, the AI assistant, the end-of-festival report). */
    public OpsScope requireFullScope(AuthUser user, UUID festivalId) {
        OpsScope s = scope(user, festivalId);
        if (!s.full()) throw ApiException.forbidden();
        return s;
    }

    /** Managers and admins coordinate: assign, publish alerts, manage the team. */
    public void requireManager(AuthUser user, UUID festivalId) {
        requireOpsAccess(user, festivalId);
        if (!user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
    }
}
