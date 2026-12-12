package io.safewave.ticket;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** One festival ticket. The code itself is never stored, only its salted hash. */
@Entity
@Table(name = "festival_tickets")
@Getter
@Setter
public class FestivalTicket {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "code_hash", nullable = false)
    private String codeHash;
    @Column(name = "ticket_type", nullable = false)
    private String ticketType = "General admission";
    @Column(name = "user_id")
    private UUID userId;
    @Column(name = "claimed_at")
    private Instant claimedAt;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
