package io.safewave.notification;

import io.safewave.security.AuthUser;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
    private final NotificationService service;

    public NotificationController(NotificationService service) { this.service = service; }

    @GetMapping
    public List<NotificationService.NotificationView> list(AuthUser me) {
        return service.list(me.id());
    }

    @GetMapping("/unread-count")
    public Map<String, Long> unread(AuthUser me) {
        return Map.of("count", service.unread(me.id()));
    }

    @PostMapping("/{id}/read")
    public ResponseEntity<Void> read(AuthUser me, @PathVariable UUID id) {
        service.markRead(me.id(), id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/read-all")
    public ResponseEntity<Void> readAll(AuthUser me) {
        service.markAllRead(me.id());
        return ResponseEntity.noContent().build();
    }
}
