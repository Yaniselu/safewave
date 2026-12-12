package io.safewave.ticket;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class TicketCodesTest {
    private final UUID festival = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Test
    void normalizeIgnoresCaseSpacesAndDashes() {
        assertThat(TicketCodes.normalize(" sw26-demo 0042 ")).isEqualTo("SW26DEMO0042");
        assertThat(TicketCodes.normalize(null)).isEmpty();
    }

    @Test
    void sameCodeTypedDifferentlyGivesSameHash() {
        assertThat(TicketCodes.hash(festival, "SW26-DEMO-0042")).isEqualTo(TicketCodes.hash(festival, "sw26demo0042"));
    }

    @Test
    void hashIsPerFestivalAndNeverTheCodeItself() {
        String h = TicketCodes.hash(festival, "SW26-DEMO-0042");
        assertThat(h).hasSize(64).doesNotContainIgnoringCase("DEMO");
        assertThat(TicketCodes.hash(UUID.randomUUID(), "SW26-DEMO-0042")).isNotEqualTo(h);
    }
}
