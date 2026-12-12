package io.safewave.ai;

import java.time.Instant;
import java.util.List;

/** Aggregated, anonymised view of a festival's operations, given to the AI assistant. */
public record OpsSnapshot(String festival, Instant generatedAt, List<ZoneState> zones, Counts counts,
                          List<CategoryCount> topCategories, List<RecentReport> recentReports, List<String> openInsights) {

    public record ZoneState(String name, String kind, int densityPct, String level, int trend, int activeReports,
                            int openHelpRequests, boolean flagged) {}

    public record Counts(long totalReports, long openReports, long inProgressReports, long resolvedReports,
                         long activeHelpRequests, long resolvedHelpRequests, Long avgResolutionMinutes) {}

    public record CategoryCount(String category, long count) {}

    public record RecentReport(String zone, String category, String priority, String status, long minutesAgo,
                               String description) {}
}
