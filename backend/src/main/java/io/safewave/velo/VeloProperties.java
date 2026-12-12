package io.safewave.velo;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * Velo AI, the participant assistant. Uses Google Gemini when GEMINI_API_KEY is set on the server
 * (never in the apps); otherwise a transparent rule-based fallback answers.
 */
@ConfigurationProperties("safewave.velo")
public record VeloProperties(boolean enabled, String model, String apiBase, Duration timeout, int maxTurns) {
    public VeloProperties {
        if (model == null || model.isBlank()) model = "gemini-2.5-flash";
        if (apiBase == null || apiBase.isBlank()) apiBase = "https://generativelanguage.googleapis.com/v1beta";
        if (timeout == null) timeout = Duration.ofSeconds(20);
        if (maxTurns <= 0) maxTurns = 12;
    }
}
