package io.safewave.feedback;

import io.safewave.common.Text;
import io.safewave.festival.FestivalService;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

@Service
public class FeedbackService {
    private final FeedbackRepository repo;
    private final FestivalService festivals;
    private final AccessService access;
    private final RateLimiter limiter;

    public FeedbackService(FeedbackRepository repo, FestivalService festivals, AccessService access, RateLimiter limiter) {
        this.repo = repo;
        this.festivals = festivals;
        this.access = access;
        this.limiter = limiter;
    }

    public record SubmitRequest(@Min(1) @Max(5) int rating, @Min(1) @Max(5) Integer safetyRating, @Size(max = 1000) String comment) {}

    public record FeedbackView(int rating, Integer safetyRating, String comment, Instant createdAt) {}

    public record Summary(long count, Double averageRating, Double averageSafety, long[] distribution, List<FeedbackView> recent) {}

    @Transactional
    public FeedbackView submit(AuthUser user, UUID festivalId, SubmitRequest req) {
        limiter.require("feedback:" + user.id(), 5, 5);
        festivals.require(festivalId);
        Feedback f = repo.findByFestivalIdAndUserId(festivalId, user.id()).orElseGet(Feedback::new);
        f.setFestivalId(festivalId);
        f.setUserId(user.id());
        f.setRating((short) req.rating());
        f.setSafetyRating(req.safetyRating() == null ? null : req.safetyRating().shortValue());
        f.setComment(Text.truncate(Text.clean(req.comment()), 1000));
        f.setCreatedAt(Instant.now());
        repo.save(f);
        return view(f);
    }

    @Transactional(readOnly = true)
    public Optional<FeedbackView> mine(AuthUser user, UUID festivalId) {
        return repo.findByFestivalIdAndUserId(festivalId, user.id()).map(FeedbackService::view);
    }

    /** Aggregated and anonymous: organizers never see who wrote which comment. */
    @Transactional(readOnly = true)
    public Summary summary(AuthUser user, UUID festivalId) {
        access.requireFullScope(user, festivalId);
        List<Feedback> all = repo.findByFestivalIdOrderByCreatedAtDesc(festivalId);
        long[] dist = new long[5];
        all.forEach(f -> dist[f.getRating() - 1]++);
        Double avg = all.isEmpty() ? null : Math.round(all.stream().mapToInt(Feedback::getRating).average().orElse(0) * 10) / 10.0;
        Double safety = all.stream().map(Feedback::getSafetyRating).filter(Objects::nonNull).mapToInt(Short::intValue).average()
                .stream().map(d -> Math.round(d * 10) / 10.0).boxed().findFirst().orElse(null);
        return new Summary(all.size(), avg, safety, dist,
                all.stream().filter(f -> f.getComment() != null).limit(20).map(FeedbackService::view).toList());
    }

    private static FeedbackView view(Feedback f) {
        return new FeedbackView(f.getRating(), f.getSafetyRating() == null ? null : f.getSafetyRating().intValue(), f.getComment(), f.getCreatedAt());
    }
}
