package io.safewave.report;

import java.util.UUID;

/** Published inside the creating transaction; AI analysis runs after commit. */
public record ReportCreatedEvent(UUID reportId) {}
