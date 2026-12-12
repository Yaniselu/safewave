package io.safewave.demo;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("safewave.demo")
public record DemoProperties(boolean enabled, String participantPassword, String staffPassword) {}
