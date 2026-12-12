package io.safewave.report;

public enum ReportCategory {
    CROWDED_AREA("Crowded area"),
    LONG_QUEUE("Long queue"),
    LOST_ITEM("Lost item"),
    INFRASTRUCTURE("Infrastructure issue"),
    MEDICAL("Medical assistance needed"),
    OTHER("Other");

    private final String label;
    ReportCategory(String label) { this.label = label; }
    public String label() { return label; }
}
