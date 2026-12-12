package io.safewave.dashboard;

import io.safewave.security.AuthUser;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/ops/festivals/{festivalId}")
public class DashboardController {
    private final DashboardService service;

    public DashboardController(DashboardService service) { this.service = service; }

    @GetMapping("/overview")
    public DashboardService.Overview overview(AuthUser user, @PathVariable UUID festivalId) {
        return service.overview(user, festivalId);
    }

    @GetMapping("/analytics")
    public DashboardService.Analytics analytics(AuthUser user, @PathVariable UUID festivalId, @RequestParam(defaultValue = "6") int hours) {
        return service.analytics(user, festivalId, hours);
    }
}
