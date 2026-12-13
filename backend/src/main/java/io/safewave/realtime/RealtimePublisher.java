package io.safewave.realtime;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import io.safewave.security.OpsScope;
import io.safewave.team.TeamKind;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/**
 * Pushes events to connected clients. Inside a transaction, messages are only sent after
 * commit, so nobody ever sees data that was rolled back.
 */
@Component
public class RealtimePublisher {
    private final SimpMessagingTemplate template;

    public RealtimePublisher(SimpMessagingTemplate template) { this.template = template; }

    public record Envelope(String type, Object data, Instant at) {}

    /** Every staff member of a festival: management and all field teams (alerts, closures, line-up...). */
    public void toOps(UUID festivalId, String type, Object data) {
        toOps(festivalId, type, data, OpsScope.FIELD_TEAMS);
    }

    /**
     * Management plus only the field teams in {@code teams}. Each team has its own topic, so a medic's
     * browser never even receives a lost-item report (least privilege on the wire, not just in the UI).
     */
    public void toOps(UUID festivalId, String type, Object data, Collection<TeamKind> teams) {
        Envelope env = new Envelope(type, data, Instant.now());
        String base = "/topic/festival." + festivalId + ".ops";
        send(() -> {
            template.convertAndSend(base, env);
            for (TeamKind t : teams) if (OpsScope.FIELD_TEAMS.contains(t)) template.convertAndSend(base + "." + t.name(), env);
        });
    }

    /** Management only (Command Center, managers, admins). */
    public void toManagement(UUID festivalId, String type, Object data) {
        toOps(festivalId, type, data, List.of());
    }

    /** Everyone following a festival (participants and organizers). */
    public void toPublic(UUID festivalId, String type, Object data) {
        send(() -> template.convertAndSend("/topic/festival." + festivalId + ".public", new Envelope(type, data, Instant.now())));
    }

    /** One user's private queue, on all of their devices. */
    public void toUser(UUID userId, String type, Object data) {
        send(() -> template.convertAndSendToUser(userId.toString(), "/queue/notifications", new Envelope(type, data, Instant.now())));
    }

    private static void send(Runnable r) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { r.run(); }
            });
        } else {
            r.run();
        }
    }
}
