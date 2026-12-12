package io.safewave.feedback;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
public class FeedbackController {
    private final FeedbackService service;

    public FeedbackController(FeedbackService service) { this.service = service; }

    @PutMapping("/api/festivals/{festivalId}/feedback")
    public FeedbackService.FeedbackView submit(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody FeedbackService.SubmitRequest req) {
        return service.submit(user, festivalId, req);
    }

    @GetMapping("/api/festivals/{festivalId}/feedback/mine")
    public ResponseEntity<FeedbackService.FeedbackView> mine(AuthUser user, @PathVariable UUID festivalId) {
        return service.mine(user, festivalId).map(ResponseEntity::ok).orElse(ResponseEntity.noContent().build());
    }

    @GetMapping("/api/ops/festivals/{festivalId}/feedback")
    public FeedbackService.Summary summary(AuthUser user, @PathVariable UUID festivalId) {
        return service.summary(user, festivalId);
    }
}
