package io.safewave.help;

import io.safewave.team.TeamKind;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class HelpRoutingTest {
    @Test
    void everyKindHasATeamAndNeverTheCommandTeam() {
        for (HelpKind k : HelpKind.values()) assertThat(HelpRequest.defaultTeam(k)).isNotNull().isNotEqualTo(TeamKind.COMMAND);
    }

    @Test
    void medicalSituationsGoToMedics() {
        assertThat(HelpRequest.defaultTeam(HelpKind.UNWELL)).isEqualTo(TeamKind.MEDICAL);
        assertThat(HelpRequest.defaultTeam(HelpKind.INJURY)).isEqualTo(TeamKind.MEDICAL);
        assertThat(HelpRequest.defaultTeam(HelpKind.UNSAFE)).isEqualTo(TeamKind.SECURITY);
    }
}
