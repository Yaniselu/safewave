package io.safewave.ai;

import io.safewave.common.Priority;
import com.fasterxml.jackson.annotation.JsonRawValue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class AiDtos {
    private AiDtos() {}

    public record InsightView(UUID id, UUID festivalId, UUID zoneId, String zoneName, InsightKind kind, Priority severity,
                              String title, String summary, List<String> recommendations, @JsonRawValue String evidence,
                              String provider, InsightStatus status, Instant createdAt, Instant updatedAt) {}

    public record Generated<T>(T result, String provider, boolean fallback, Instant generatedAt) {}

    public record AssistantRequest(@NotBlank @Size(max = 300) String question) {}

    public record AlertDraftRequest(@NotNull UUID zoneId) {}

    public record Status(String provider, boolean claudeConfigured, String model, boolean serverSideFallback) {}
}
