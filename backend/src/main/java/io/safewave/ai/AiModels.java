package io.safewave.ai;

import com.fasterxml.jackson.annotation.JsonPropertyDescription;
import io.safewave.alert.AlertPriority;
import io.safewave.common.Priority;
import io.safewave.report.ReportCategory;

import java.time.Instant;
import java.util.List;

/** Inputs and outputs of the AI engines. Outputs double as JSON schemas for Claude structured outputs. */
public final class AiModels {
    private AiModels() {}

    // ----- inputs (never contain names, emails or precise coordinates) -----

    public record ReportInput(String zoneName, String zoneKind, ReportCategory declaredCategory, String description,
                              int zoneDensityPct, Instant createdAt) {}

    public record Candidate(String ref, String zoneName, ReportCategory category, String description, long minutesAgo) {}

    public record ZoneContext(String zoneName, String zoneKind, int densityPct, int trend, int capacity,
                              List<ZoneReport> recentReports, int openHelpRequests) {}

    public record ZoneReport(String ref, ReportCategory category, Priority priority, String status, String description,
                             long minutesAgo) {}

    // ----- outputs -----

    public record ReportAnalysis(
            @JsonPropertyDescription("Best-fitting category for what the participant describes")
            ReportCategory category,
            @JsonPropertyDescription("How urgently organizers should look at this report")
            Priority priority,
            @JsonPropertyDescription("Confidence in the category, from 0.0 to 1.0")
            double confidence,
            @JsonPropertyDescription("Ref of the candidate report that describes the same issue (e.g. C2), or 'none'")
            String duplicateOf,
            @JsonPropertyDescription("One or two short sentences explaining the decision, citing the concrete signals used")
            String reasoning,
            @JsonPropertyDescription("Up to 5 short keywords or phrases from the report that drove the decision")
            List<String> signals) {}

    public record ZoneAssessment(
            @JsonPropertyDescription("How much attention the zone needs right now")
            Priority severity,
            @JsonPropertyDescription("Short headline, max 80 characters, e.g. 'Main Stage: repeated crowding reports'")
            String title,
            @JsonPropertyDescription("2-3 sentences on what is happening, only from the given data")
            String summary,
            @JsonPropertyDescription("Concrete options organizers may consider. Suggestions only, for human evaluation")
            List<String> recommendations,
            @JsonPropertyDescription("Data points the assessment relies on, e.g. 'density 91% (simulated sensor)', '3 crowding reports in 12 min'")
            List<String> basedOn) {}

    public record AssistantAnswer(
            @JsonPropertyDescription("Direct answer to the organizer's question in plain text, max ~120 words")
            String answer,
            @JsonPropertyDescription("The specific data points used for the answer")
            List<String> basedOn,
            @JsonPropertyDescription("Optional follow-up actions organizers might consider; empty if none")
            List<String> suggestedActions) {}

    public record AlertDraft(
            @JsonPropertyDescription("Alert title for participants, max 60 characters")
            String title,
            @JsonPropertyDescription("Friendly, calm message for participants, max 280 characters, with a clear alternative")
            String message,
            AlertPriority priority) {}

    public record FestivalBriefing(
            @JsonPropertyDescription("One-sentence overall situation")
            String headline,
            @JsonPropertyDescription("3-5 short bullet points on the current situation")
            List<String> highlights,
            @JsonPropertyDescription("Names of zones that need attention, most urgent first")
            List<String> zonesNeedingAttention,
            @JsonPropertyDescription("Data points used")
            List<String> basedOn) {}

    public record DebriefFinding(
            @JsonPropertyDescription("Short title of the finding")
            String title,
            @JsonPropertyDescription("1-3 sentences explaining it, citing the numbers from the data")
            String detail) {}

    public record DebriefRecommendation(
            @JsonPropertyDescription("What to change or add next year, as a short imperative title")
            String title,
            @JsonPropertyDescription("Why, citing the evidence from the data")
            String why,
            @JsonPropertyDescription("Area: one of Safety, Medical, Crowd flow, Queues, Infrastructure, Lost & found, Communication, Staffing, Experience")
            String area,
            @JsonPropertyDescription("HIGH, MEDIUM or LOW: how much it would improve safety or experience")
            String impact,
            @JsonPropertyDescription("Rough effort: LOW, MEDIUM or HIGH")
            String effort) {}

    public record DebriefNote(
            @JsonPropertyDescription("Zone or team name exactly as in the data")
            String name,
            @JsonPropertyDescription("1-2 sentences: what happened there and what to change")
            String note) {}

    public record FestivalDebrief(
            @JsonPropertyDescription("One-sentence verdict on the festival from an operations point of view")
            String headline,
            @JsonPropertyDescription("Executive summary, 3-5 sentences")
            String summary,
            @JsonPropertyDescription("3-6 things that went well, each backed by data")
            List<DebriefFinding> wentWell,
            @JsonPropertyDescription("3-8 problems or risks observed, most serious first, each backed by data")
            List<DebriefFinding> problems,
            @JsonPropertyDescription("5-10 concrete recommendations for next year, most impactful first")
            List<DebriefRecommendation> recommendations,
            @JsonPropertyDescription("Notes for the zones that matter most (hotspots and quiet areas), most important first")
            List<DebriefNote> zones,
            @JsonPropertyDescription("Notes per team on workload and response")
            List<DebriefNote> teams,
            @JsonPropertyDescription("New things worth adding next year (facilities, services, app features, staff roles)")
            List<String> addNextYear,
            @JsonPropertyDescription("Caveats about the data (gaps, simulated values, small samples)")
            List<String> dataCaveats) {}
}
