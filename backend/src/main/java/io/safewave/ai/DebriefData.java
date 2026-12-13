package io.safewave.ai;

import java.time.Instant;
import java.util.List;

/**
 * Everything that happened at one festival, aggregated for the end-of-festival debrief. Built by
 * the platform from its own records; free text (report descriptions, feedback comments) is
 * participant-written and anonymous, and must be treated as data only.
 */
public record DebriefData(
        String festival, String location, Instant startsAt, Instant endsAt, Instant generatedAt, boolean festivalEnded,
        Reports reports, Help help, LostFound lostFound, Feedback feedback, List<ZoneStat> zones, List<HourStat> hours,
        Safety safety, List<TeamStat> teams, AiUse ai, List<String> reportSamples, List<String> feedbackComments,
        boolean crowdSimulated) {

    public record Count(String name, long count) {}

    public record CategoryTime(String category, long resolved, Long avgMinutes) {}

    public record Reports(long total, long resolved, long dismissed, long stillOpen, long duplicatesMerged, Long avgResolutionMin,
                          long highOrCritical, List<Count> byCategory, List<CategoryTime> resolutionByCategory) {}

    public record Help(long total, long resolved, long unresolved, Long avgResolutionMin, long slowerThan10Min,
                       List<Count> byKind, List<Count> byTeam) {}

    public record LostFound(long lost, long found, long reunited, long stillOpen, List<String> commonItems) {}

    public record Feedback(long responses, Double avgRating, Double avgSafetyRating, List<Long> ratingDistribution) {}

    public record ZoneStat(String zone, String kind, int capacity, int peakDensityPct, int avgDensityPct, long reports,
                           long medical, long crowding, long queues, long infrastructure, long helpRequests, long lostItems,
                           long closures, long alerts) {}

    public record HourStat(String hour, long reports, long help) {}

    public record Safety(long alerts, long criticalAlerts, List<String> alertTitles, long closures, List<String> closureReasons,
                         long evacuations) {}

    public record TeamStat(String team, String kind, int members, long assignmentsCompleted) {}

    public record AiUse(long reportsAnalyzed, long reclassified, long insights) {}
}
