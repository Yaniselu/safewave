package io.safewave.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.Arrays;
import java.util.List;

/** OAuth client ids accepted for Sign in with Google / Apple (comma-separated). Empty = provider off. */
@ConfigurationProperties("safewave.oauth")
public record OAuthProperties(String googleClientIds, String appleClientIds) {
    List<String> ids(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        return Arrays.stream(raw.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }
}
