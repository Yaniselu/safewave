package io.safewave.common;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.List;

/** Small geometry helpers for zone polygons stored as a JSON ring of [lng, lat] pairs. */
public final class Geo {
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private Geo() {}

    public static List<double[]> ring(String json) {
        List<double[]> out = new ArrayList<>();
        if (json == null) return out;
        JsonNode node = JSON.readTree(json);
        for (JsonNode p : node) out.add(new double[]{p.get(0).asDouble(), p.get(1).asDouble()});
        return out;
    }

    /** Ray casting point-in-polygon test. */
    public static boolean contains(List<double[]> ring, double lat, double lng) {
        boolean inside = false;
        for (int i = 0, j = ring.size() - 1; i < ring.size(); j = i++) {
            double xi = ring.get(i)[0], yi = ring.get(i)[1], xj = ring.get(j)[0], yj = ring.get(j)[1];
            if ((yi > lat) != (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
    }

    /** Distance in metres (equirectangular approximation, fine at festival scale). */
    public static double metres(double lat1, double lng1, double lat2, double lng2) {
        double x = Math.toRadians(lng2 - lng1) * Math.cos(Math.toRadians((lat1 + lat2) / 2));
        double y = Math.toRadians(lat2 - lat1);
        return Math.sqrt(x * x + y * y) * 6_371_000;
    }
}
