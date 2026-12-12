package io.safewave.auth;

import io.safewave.user.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

public final class AuthDtos {
    private AuthDtos() {}

    public record RegisterRequest(
            @NotBlank @Email @Size(max = 254) String email,
            @NotBlank @Size(min = 10, max = 128, message = "Password must be 10-128 characters") String password,
            @NotBlank @Size(min = 2, max = 60) String displayName) {}

    public record LoginRequest(
            @NotBlank @Email @Size(max = 254) String email,
            @NotBlank @Size(max = 128) String password) {}

    public record DemoLoginRequest(@NotBlank String account) {}

    public record UserView(UUID id, String email, String displayName, Role role, String avatarUrl,
                           UUID selectedFestivalId, List<UUID> organizerFestivalIds) {}

    public record AuthResponse(String accessToken, long expiresIn, UserView user) {}

    public record DemoAccount(String key, String label, String description, Role role) {}
}
