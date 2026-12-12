package io.safewave.feedback;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface FeedbackRepository extends JpaRepository<Feedback, UUID> {
    Optional<Feedback> findByFestivalIdAndUserId(UUID festivalId, UUID userId);

    List<Feedback> findByFestivalIdOrderByCreatedAtDesc(UUID festivalId);
}
