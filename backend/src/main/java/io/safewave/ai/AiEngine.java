package io.safewave.ai;

import java.util.List;

/** A provider of AI analysis. Implementations must be side-effect free: they only suggest. */
public interface AiEngine {
    String name();

    boolean available();

    AiModels.ReportAnalysis analyzeReport(AiModels.ReportInput report, List<AiModels.Candidate> candidates);

    AiModels.ZoneAssessment assessZone(AiModels.ZoneContext zone);

    AiModels.AssistantAnswer answer(String question, OpsSnapshot snapshot);

    AiModels.AlertDraft draftAlert(AiModels.ZoneContext zone);

    AiModels.FestivalBriefing briefing(OpsSnapshot snapshot);

    /** End-of-festival review: what went well, what went wrong, what to change next year. */
    AiModels.FestivalDebrief debrief(DebriefData data);
}
