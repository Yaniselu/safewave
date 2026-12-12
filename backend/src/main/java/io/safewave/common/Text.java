package io.safewave.common;

import java.util.regex.Pattern;

/** Input normalisation for free text coming from users. */
public final class Text {
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cntrl}&&[^\\n\\t]]");
    private static final Pattern MANY_NEWLINES = Pattern.compile("\\n{3,}");

    private Text() {}

    /** Trims, removes control characters and collapses runs of blank lines. Null/blank becomes null. */
    public static String clean(String input) {
        if (input == null) return null;
        String s = CONTROL.matcher(input.replace("\r\n", "\n")).replaceAll("");
        s = MANY_NEWLINES.matcher(s).replaceAll("\n\n").strip();
        return s.isEmpty() ? null : s;
    }

    /** Single-line variant for names and titles. */
    public static String cleanLine(String input) {
        String s = clean(input);
        return s == null ? null : s.replaceAll("\\s+", " ");
    }

    public static String truncate(String s, int max) {
        if (s == null || s.length() <= max) return s;
        return s.substring(0, Math.max(0, max - 1)) + "…";
    }
}
