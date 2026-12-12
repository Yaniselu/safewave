package io.safewave.feedback;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "feedback")
@Getter
@Setter
public class Feedback {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(nullable = false)
    private short rating;
    @Column(name = "safety_rating")
    private Short safetyRating;
    private String comment;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();
}
