package io.safewave.ai;

import io.safewave.common.Priority;
import io.safewave.report.ReportCategory;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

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
}
