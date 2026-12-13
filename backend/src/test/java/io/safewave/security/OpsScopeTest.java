package io.safewave.security;

import io.safewave.report.ReportCategory;
import io.safewave.team.TeamKind;
import org.junit.jupiter.api.Test;

import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class OpsScopeTest {
    private final UUID me = UUID.randomUUID();
    private final UUID festival = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Test
    void medicSeesOnlyMedicalWork() {
        OpsScope medic = new OpsScope(me, false, Set.of(TeamKind.MEDICAL));
        assertTrue(medic.seesReport(ReportCategory.MEDICAL, null, null, null));
        assertFalse(medic.seesReport(ReportCategory.LOST_ITEM, null, null, null));
        assertFalse(medic.seesReport(ReportCategory.LONG_QUEUE, null, null, null));
        // The AI reclassified a "crowded" report as medical: the medics need it.
        assertTrue(medic.seesReport(ReportCategory.CROWDED_AREA, ReportCategory.MEDICAL, null, null));
        assertTrue(medic.seesHelp(TeamKind.MEDICAL, null, null));
        assertFalse(medic.seesHelp(TeamKind.INFO, null, null));
        assertFalse(medic.lostFound());
        assertFalse(medic.insights());
        assertEquals(List.of("/topic/festival." + festival + ".ops.MEDICAL"), medic.topics(festival));
    }

    @Test
    void assignedWorkIsAlwaysVisible() {
        OpsScope info = new OpsScope(me, false, Set.of(TeamKind.INFO));
        assertTrue(info.seesReport(ReportCategory.MEDICAL, null, me, TeamKind.MEDICAL));
        assertTrue(info.seesHelp(TeamKind.MEDICAL, null, me));
        assertTrue(info.seesHelp(TeamKind.MEDICAL, TeamKind.INFO, null));
    }

    @Test
    void managementSeesEverything() {
        OpsScope boss = OpsScope.everything(me);
        for (ReportCategory c : ReportCategory.values()) assertTrue(boss.seesReport(c, null, null, null));
        assertTrue(boss.lostFound());
        assertEquals(List.of("/topic/festival." + festival + ".ops"), boss.topics(festival));
        assertTrue(boss.maySubscribe(null));
    }

    @Test
    void subscriptionsAreLimitedToOwnTeams() {
        OpsScope security = new OpsScope(me, false, EnumSet.of(TeamKind.SECURITY));
        assertTrue(security.maySubscribe("SECURITY"));
        assertFalse(security.maySubscribe("MEDICAL"));
        assertFalse(security.maySubscribe(null));
        assertFalse(security.maySubscribe("NOPE"));
        assertTrue(security.lostFound());
        assertTrue(security.insights());
    }

    @Test
    void audienceCoversEveryTeamThatActsOnACategory() {
        assertEquals(EnumSet.of(TeamKind.MEDICAL), OpsScope.audienceFor(ReportCategory.MEDICAL));
        assertEquals(EnumSet.of(TeamKind.SECURITY, TeamKind.OPERATIONS), OpsScope.audienceFor(ReportCategory.CROWDED_AREA));
        assertEquals(EnumSet.of(TeamKind.INFO, TeamKind.MEDICAL), OpsScope.audienceFor(ReportCategory.LOST_ITEM, ReportCategory.MEDICAL));
    }
}
