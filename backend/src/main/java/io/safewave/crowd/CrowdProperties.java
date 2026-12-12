package io.safewave.crowd;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@ConfigurationProperties("safewave.crowd")
public record CrowdProperties(boolean simulatorEnabled, Duration tick) {}
