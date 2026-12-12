package io.safewave.velo;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.util.List;
import java.util.UUID;

public final class VeloDtos {
    private VeloDtos() {}

    public record ChatMessage(@NotBlank @Pattern(regexp = "user|velo") String role, @NotBlank @Size(max = 1000) String text) {}

    /** The conversation so far (the server keeps no chat history) and, optionally, where the participant is. */
    public record ChatRequest(@NotEmpty @Size(max = 24) List<@Valid ChatMessage> messages,
                              @DecimalMin("-90") @DecimalMax("90") Double lat,
                              @DecimalMin("-180") @DecimalMax("180") Double lng) {}

    /**
     * Something the app can do with one tap. NAVIGATE: draw the walking route to a zone or place.
     * OPEN: open a screen (REPORT, HELP, EMERGENCY, LOST_FOUND, TICKET). CALL: dial 112.
     */
    public record Action(String type, String targetKind, UUID targetId, String label, String screen) {
        static Action navigate(String kind, UUID id, String label) { return new Action("NAVIGATE", kind, id, label, null); }
        static Action open(String screen, String label) { return new Action("OPEN", null, null, label, screen); }
        static Action call112(String label) { return new Action("CALL", null, null, label, "112"); }
    }

    /** engine: "gemini:<model>" or "rules". emergency: the message looked like a life-threatening situation. */
    public record ChatResponse(String reply, List<Action> actions, String engine, boolean emergency) {}

    public record Status(String name, String engine, boolean ai) {}
}
