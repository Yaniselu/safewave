package io.safewave.alert;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
public class AlertController {
    private final AlertService service;

    public AlertController(AlertService service) { this.service = service; }

    @GetMapping("/api/festivals/{festivalId}/alerts")
    public List<AlertService.AlertView> active(@PathVariable UUID festivalId) {
        return service.active(festivalId);
    }

    @GetMapping("/api/ops/festivals/{festivalId}/alerts")
    public List<AlertService.AlertView> history(AuthUser user, @PathVariable UUID festivalId) {
        return service.history(user, festivalId);
    }

    @PostMapping("/api/ops/festivals/{festivalId}/alerts")
    @ResponseStatus(HttpStatus.CREATED)
    public AlertService.AlertView publish(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody AlertService.CreateRequest req) {
        return service.publish(user, festivalId, req);
    }

    @PostMapping("/api/ops/alerts/{id}/expire")
    public AlertService.AlertView expire(AuthUser user, @PathVariable UUID id) {
        return service.expire(user, id);
    }
}
