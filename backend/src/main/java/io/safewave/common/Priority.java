package io.safewave.common;

public enum Priority {
    LOW, MEDIUM, HIGH, CRITICAL;

    public int weight() { return ordinal() + 1; }

    public Priority max(Priority other) {
        return other != null && other.ordinal() > ordinal() ? other : this;
    }
}
