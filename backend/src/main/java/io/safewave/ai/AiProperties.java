package io.safewave.ai;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@ConfigurationProperties("safewave.ai")
public record AiProperties(boolean enabled, String model, Duration timeout, Duration duplicateWindow,
                           Duration attentionWindow, int attentionThreshold) {}
