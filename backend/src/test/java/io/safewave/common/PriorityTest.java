package io.safewave.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** The AI may raise a report's priority but must never lower a human decision. */
class PriorityTest {
    @Test
    void maxNeverLowersHumanPriority() {
        assertThat(Priority.HIGH.max(Priority.LOW)).isEqualTo(Priority.HIGH);
        assertThat(Priority.LOW.max(Priority.CRITICAL)).isEqualTo(Priority.CRITICAL);
        assertThat(Priority.MEDIUM.max(null)).isEqualTo(Priority.MEDIUM);
    }
}
