package io.safewave.help;

public enum HelpKind {
    UNWELL("Feeling unwell"),
    INJURY("Injury"),
    LOST_PERSON("Lost friend or child"),
    UNSAFE("I feel unsafe"),
    ACCESSIBILITY("Accessibility support"),
    OTHER("Other");

    private final String label;
    HelpKind(String label) { this.label = label; }
    public String label() { return label; }
}
