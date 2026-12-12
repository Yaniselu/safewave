package io.safewave.crowd;

/** Free / Busy / Packed bands used across map colours, alerts and AI. */
public enum CrowdLevel {
    LOW, MEDIUM, HIGH;

    public static CrowdLevel of(int densityPct) {
        if (densityPct >= 70) return HIGH;
        if (densityPct >= 40) return MEDIUM;
        return LOW;
    }
}
