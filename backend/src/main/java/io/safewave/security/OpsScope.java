package io.safewave.security;

import io.safewave.report.ReportCategory;
import io.safewave.team.TeamKind;

import java.util.*;

/**
 * What one staff member may see in Control for one festival. Management (admins, managers and the
 * Command Center team) sees everything; everyone else only sees the work of their own team(s),
 * plus anything that was assigned to them personally. Least privilege: a medic does not need
 * lost-item reports, the info desk does not need medical details.
 */
public record OpsScope(UUID userId, boolean full, Set<TeamKind> teams) {

    /** Teams that act on each report category (a category may concern more than one team). */
    private static final Map<TeamKind, Set<ReportCategory>> REPORTS = Map.of(
            TeamKind.MEDICAL, EnumSet.of(ReportCategory.MEDICAL),
            TeamKind.SECURITY, EnumSet.of(ReportCategory.CROWDED_AREA, ReportCategory.OTHER),
            TeamKind.OPERATIONS, EnumSet.of(ReportCategory.CROWDED_AREA, ReportCategory.LONG_QUEUE, ReportCategory.INFRASTRUCTURE, ReportCategory.OTHER),
            TeamKind.INFO, EnumSet.of(ReportCategory.LOST_ITEM, ReportCategory.OTHER));

    /** Field teams that handle lost &amp; found and crowd-risk AI insights. */
    public static final Set<TeamKind> LOST_FOUND_TEAMS = EnumSet.of(TeamKind.INFO, TeamKind.SECURITY);
    public static final Set<TeamKind> INSIGHT_TEAMS = EnumSet.of(TeamKind.SECURITY, TeamKind.OPERATIONS);
    /** Teams that have their own realtime topic (Command is management and listens on the main one). */
    public static final Set<TeamKind> FIELD_TEAMS = EnumSet.of(TeamKind.MEDICAL, TeamKind.SECURITY, TeamKind.OPERATIONS, TeamKind.INFO);

    public OpsScope {
        teams = teams.isEmpty() ? Set.of() : Collections.unmodifiableSet(EnumSet.copyOf(teams));
    }

    public static OpsScope everything(UUID userId) {
        return new OpsScope(userId, true, EnumSet.allOf(TeamKind.class));
    }

    /** Teams that should hear about a report of these categories. */
    public static Set<TeamKind> audienceFor(ReportCategory... categories) {
        EnumSet<TeamKind> out = EnumSet.noneOf(TeamKind.class);
        for (ReportCategory c : categories) {
            if (c == null) continue;
            REPORTS.forEach((team, cats) -> { if (cats.contains(c)) out.add(team); });
        }
        return out;
    }

    public Set<ReportCategory> reportCategories() {
        if (full) return EnumSet.allOf(ReportCategory.class);
        EnumSet<ReportCategory> out = EnumSet.noneOf(ReportCategory.class);
        for (TeamKind t : teams) out.addAll(REPORTS.getOrDefault(t, Set.of()));
        return out;
    }

    public boolean seesReport(ReportCategory category, ReportCategory aiCategory, UUID assigneeUserId, TeamKind assigneeTeam) {
        if (full || userId.equals(assigneeUserId) || (assigneeTeam != null && teams.contains(assigneeTeam))) return true;
        Set<ReportCategory> mine = reportCategories();
        return mine.contains(category) || (aiCategory != null && mine.contains(aiCategory));
    }

    public boolean seesHelp(TeamKind requestedTeam, TeamKind assignedTeam, UUID assigneeUserId) {
        if (full || userId.equals(assigneeUserId)) return true;
        return (requestedTeam != null && teams.contains(requestedTeam)) || (assignedTeam != null && teams.contains(assignedTeam));
    }

    public boolean lostFound() { return full || teams.stream().anyMatch(LOST_FOUND_TEAMS::contains); }

    public boolean insights() { return full || teams.stream().anyMatch(INSIGHT_TEAMS::contains); }

    /** Realtime topics this person may (and should) subscribe to. */
    public List<String> topics(UUID festivalId) {
        String base = "/topic/festival." + festivalId + ".ops";
        if (full) return List.of(base);
        return teams.stream().filter(FIELD_TEAMS::contains).sorted().map(t -> base + "." + t.name()).toList();
    }

    public boolean maySubscribe(String opsSuffix) {
        if (opsSuffix == null || opsSuffix.isEmpty()) return full;
        if (full) return true;
        try {
            return teams.contains(TeamKind.valueOf(opsSuffix));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
