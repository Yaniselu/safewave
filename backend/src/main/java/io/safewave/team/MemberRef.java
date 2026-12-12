package io.safewave.team;

import java.util.UUID;

/** Compact view of a staff member, safe to show to organizers. */
public record MemberRef(UUID id, UUID userId, String name, String title, UUID teamId, String team, TeamKind teamKind,
                        MemberStatus status) {
    public static MemberRef of(TeamMember m) {
        if (m == null) return null;
        return new MemberRef(m.getId(), m.getUser().getId(), m.getUser().getDisplayName(), m.getTitle(),
                m.getTeam().getId(), m.getTeam().getName(), m.getTeam().getKind(), m.getStatus());
    }
}
