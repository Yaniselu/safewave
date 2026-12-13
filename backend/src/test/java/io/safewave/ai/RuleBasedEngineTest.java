package io.safewave.ai;

import io.safewave.common.Priority;
import io.safewave.report.ReportCategory;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.*;

class RuleBasedEngineTest {
    private final RuleBasedEngine engine = new RuleBasedEngine();

    private AiModels.ReportAnalysis analyze(ReportCategory declared, String text, int density, List<AiModels.Candidate> candidates) {
        return engine.analyzeReport(new AiModels.ReportInput("Main Stage", "STAGE", declared, text, density, Instant.now()), candidates);
    }

    @Test
    void classifiesCrowdingAndExplainsWhy() {
        var a = analyze(ReportCategory.OTHER, "Huge crowd at the barrier, people pushing", 60, List.of());
        assertThat(a.category()).isEqualTo(ReportCategory.CROWDED_AREA);
        assertThat(a.priority()).isEqualTo(Priority.MEDIUM);
        assertThat(a.reasoning()).contains("crowded area").contains("60%");
        assertThat(a.confidence()).isBetween(0.0, 1.0);
    }

    @Test
    void highDensityRaisesCrowdPriority() {
        assertThat(analyze(ReportCategory.CROWDED_AREA, "very crowded here", 90, List.of()).priority()).isEqualTo(Priority.HIGH);
    }

    @Test
    void medicalSignalsOutrankOtherCategories() {
        var a = analyze(ReportCategory.LONG_QUEUE, "Long queue and someone fainted, needs a medic", 40, List.of());
        assertThat(a.category()).isEqualTo(ReportCategory.MEDICAL);
        assertThat(a.priority()).isGreaterThanOrEqualTo(Priority.HIGH);
    }

    @Test
    void dangerToLifeIsCritical() {
        assertThat(analyze(ReportCategory.OTHER, "smoke coming from the bar tent", 30, List.of()).priority()).isEqualTo(Priority.CRITICAL);
    }

    @Test
    void understandsRomanian() {
        var a = analyze(ReportCategory.OTHER, "Este foarte aglomerat, lumea se impinge", 50, List.of());
        assertThat(a.category()).isEqualTo(ReportCategory.CROWDED_AREA);
    }

    @Test
    void detectsDuplicateInSameZoneOnly() {
        var sameZone = new AiModels.Candidate("C1", "Main Stage", ReportCategory.CROWDED_AREA, "crowd pushing at the main stage barrier", 5);
        var otherZone = new AiModels.Candidate("C2", "Food Court", ReportCategory.CROWDED_AREA, "crowd pushing at the main stage barrier", 5);
        assertThat(analyze(ReportCategory.CROWDED_AREA, "people pushing at the barrier, big crowd", 70, List.of(otherZone, sameZone)).duplicateOf()).isEqualTo("C1");
        assertThat(analyze(ReportCategory.CROWDED_AREA, "people pushing at the barrier, big crowd", 70, List.of(otherZone)).duplicateOf()).isEqualTo("none");
    }

    @Test
    void unrelatedReportIsNotADuplicate() {
        var c = new AiModels.Candidate("C1", "Main Stage", ReportCategory.LOST_ITEM, "lost my black wallet", 3);
        assertThat(analyze(ReportCategory.INFRASTRUCTURE, "broken light near the toilets", 40, List.of(c)).duplicateOf()).isEqualTo("none");
    }

    @Test
    void debriefIsGroundedInTheData() {
        var zone = new DebriefData.ZoneStat("Main Stage", "STAGE", 8000, 96, 70, 12, 3, 5, 0, 1, 4, 2, 1, 1);
        var quiet = new DebriefData.ZoneStat("Chill Garden", "CHILL", 1500, 40, 20, 1, 0, 0, 0, 1, 0, 0, 0, 0);
        var data = new DebriefData("Test Fest", "Costinesti", java.time.Instant.now().minusSeconds(86400), java.time.Instant.now().minusSeconds(60),
                java.time.Instant.now(), true,
                new DebriefData.Reports(13, 9, 1, 3, 2, 18L, 4, java.util.List.of(new DebriefData.Count("CROWDED_AREA", 5)),
                        java.util.List.of(new DebriefData.CategoryTime("MEDICAL", 3, 25L))),
                new DebriefData.Help(4, 3, 1, 12L, 2, java.util.List.of(), java.util.List.of()),
                new DebriefData.LostFound(10, 4, 3, 6, java.util.List.of("phone", "wallet")),
                new DebriefData.Feedback(20, 4.3, 3.6, java.util.List.of(0L, 1L, 2L, 7L, 10L)),
                java.util.List.of(zone, quiet), java.util.List.of(new DebriefData.HourStat("Sat 23:00", 6, 2)),
                new DebriefData.Safety(3, 1, java.util.List.of("Main Stage busy"), 1, java.util.List.of("Main Stage: crowding"), 0),
                java.util.List.of(new DebriefData.TeamStat("Medical", "MEDICAL", 2, 6), new DebriefData.TeamStat("Info", "INFO", 2, 1)),
                new DebriefData.AiUse(13, 2, 4), java.util.List.of(), java.util.List.of(), true);
        AiModels.FestivalDebrief d = engine.debrief(data);
        assertFalse(d.recommendations().isEmpty());
        assertTrue(d.recommendations().stream().anyMatch(r -> r.title().contains("Main Stage")));
        assertTrue(d.problems().stream().anyMatch(p -> p.title().contains("Main Stage")));
        assertTrue(d.problems().stream().anyMatch(p -> p.title().contains("lost items")), "30% reunion rate is a problem");
        assertEquals("HIGH", d.recommendations().getFirst().impact());
        assertTrue(d.dataCaveats().stream().anyMatch(c -> c.contains("simulated")));
        assertEquals("Main Stage", d.zones().getFirst().name());
    }
}
