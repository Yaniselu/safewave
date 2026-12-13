package io.safewave.debrief;

import io.safewave.security.AuthUser;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** End-of-festival AI review. Management only (checked in the service). */
@RestController
@RequestMapping("/api/ops/festivals/{festivalId}/debrief")
public class DebriefController {
    private final DebriefService service;

    public DebriefController(DebriefService service) { this.service = service; }

    @GetMapping
    public DebriefService.DebriefView get(AuthUser user, @PathVariable UUID festivalId) {
        return service.get(user, festivalId);
    }

    @PostMapping
    public DebriefService.DebriefView generate(AuthUser user, @PathVariable UUID festivalId) {
        return service.generate(user, festivalId);
    }
}
