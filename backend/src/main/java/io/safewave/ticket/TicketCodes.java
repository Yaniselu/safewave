package io.safewave.ticket;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;

/** Ticket codes are compared case-insensitively, ignoring spaces and dashes, and stored only as a hash. */
public final class TicketCodes {
    private TicketCodes() {}

    public static String normalize(String code) {
        if (code == null) return "";
        return code.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    /** Salted per festival, so the same code at two festivals gives different hashes. */
    public static String hash(UUID festivalId, String code) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest((festivalId + ":" + normalize(code)).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
