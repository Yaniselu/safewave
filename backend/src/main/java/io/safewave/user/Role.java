package io.safewave.user;

/** Ordered by privilege; ids match the roles reference table. */
public enum Role {
    PARTICIPANT((short) 1), STAFF((short) 2), MANAGER((short) 3), ADMIN((short) 4);

    private final short id;

    Role(short id) { this.id = id; }

    public short id() { return id; }

    public boolean atLeast(Role other) { return ordinal() >= other.ordinal(); }

    public boolean isOrganizer() { return atLeast(STAFF); }

    public static Role fromId(short id) {
        for (Role r : values()) if (r.id == id) return r;
        throw new IllegalArgumentException("Unknown role id " + id);
    }
}
