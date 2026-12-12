package io.safewave.common;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class GeoTest {
    // Square around (lat 44, lng 28) with ~110 m sides; ring points are [lng, lat].
    private final List<double[]> square = List.of(
            new double[]{28.000, 44.000}, new double[]{28.0014, 44.000},
            new double[]{28.0014, 44.001}, new double[]{28.000, 44.001}, new double[]{28.000, 44.000});

    @Test
    void pointInPolygon() {
        assertThat(Geo.contains(square, 44.0005, 28.0007)).isTrue();
        assertThat(Geo.contains(square, 44.002, 28.0007)).isFalse();
    }

    @Test
    void distanceInMetres() {
        assertThat(Geo.metres(44.0, 28.0, 44.001, 28.0)).isCloseTo(111.2, within(1.0));
    }
}
