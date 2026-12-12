package io.safewave.report;

public enum ReportStatus {
    OPEN, IN_PROGRESS, RESOLVED, DISMISSED;

    public boolean isActive() { return this == OPEN || this == IN_PROGRESS; }
}
