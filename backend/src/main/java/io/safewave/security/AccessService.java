package io.safewave.security;

import io.safewave.common.ApiException;
import io.safewave.team.TeamMemberRepository;
import io.safewave.user.Role;
import org.springframework.stereotype.Service;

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

    /** Managers and admins coordinate: assign, publish alerts, manage the team. */
    public void requireManager(AuthUser user, UUID festivalId) {
        requireOpsAccess(user, festivalId);
        if (!user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
    }
}
