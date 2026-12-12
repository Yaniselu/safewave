package io.safewave.velo;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class VeloSafetyTest {
    private static boolean emergency(String s) { return VeloService.EMERGENCY.matcher(VeloService.fold(s)).find(); }

    @ParameterizedTest
    @ValueSource(strings = {
            "My friend collapsed and is not breathing", "someone is unconscious near the bar", "there's a FIRE by the food trucks",
            "Prietenul meu e inconștient", "nu mai respiră!", "s-a bătut cineva la intrare", "a leșinat o fată lângă scenă",
            "cineva se îneacă la plajă"})
    void lifeThreateningMessagesAreDetected(String text) {
        assertThat(emergency(text)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Take me to the Food Corner", "unde e toaleta?", "Which stage is least crowded?", "is the restaurant open", "Vreau la Beer Garden Stage"})
    void everydayQuestionsAreNotEmergencies(String text) {
        assertThat(emergency(text)).isFalse();
    }

    @Test
    void detectsRomanian() {
        assertThat(VeloService.looksRomanian("Unde e cea mai apropiată toaletă?")).isTrue();
        assertThat(VeloService.looksRomanian("vreau la food court")).isTrue();
        assertThat(VeloService.looksRomanian("Take me to the Food Corner")).isFalse();
        assertThat(VeloService.looksRomanian("Where is it less crowded right now?")).isFalse();
    }
}
