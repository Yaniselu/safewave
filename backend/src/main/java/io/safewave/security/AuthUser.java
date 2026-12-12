package io.safewave.security;

import io.safewave.user.Role;

import java.util.UUID;

/** The authenticated caller, resolved from a verified access token. */
public record AuthUser(UUID id, Role role, String name) {
    public boolean isOrganizer() { return role.isOrganizer(); }
    public boolean isAdmin() { return role == Role.ADMIN; }
    public boolean atLeast(Role r) { return role.atLeast(r); }
}
