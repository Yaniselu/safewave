package io.safewave.realtime;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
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

    /** Organizer channel of a festival. */
    public void toOps(UUID festivalId, String type, Object data) {
        send(() -> template.convertAndSend("/topic/festival." + festivalId + ".ops", new Envelope(type, data, Instant.now())));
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
