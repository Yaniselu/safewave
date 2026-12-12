package io.safewave.lineup;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
public class LineupController {
    private final LineupService service;

    public LineupController(LineupService service) { this.service = service; }

    @GetMapping("/api/festivals/{festivalId}/lineup")
    public LineupService.LineupView lineup(AuthUser user, @PathVariable UUID festivalId) {
        return service.lineup(festivalId, user.id());
    }

    @PutMapping("/api/performances/{id}/favorite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void star(AuthUser user, @PathVariable UUID id) { service.favorite(user, id, true); }

    @DeleteMapping("/api/performances/{id}/favorite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unstar(AuthUser user, @PathVariable UUID id) { service.favorite(user, id, false); }

    @GetMapping("/api/ops/festivals/{festivalId}/lineup")
    public LineupService.LineupView ops(AuthUser user, @PathVariable UUID festivalId) { return service.opsLineup(user, festivalId); }

    @PostMapping("/api/ops/festivals/{festivalId}/lineup")
    @ResponseStatus(HttpStatus.CREATED)
    public LineupService.PerformanceView create(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody LineupService.SaveRequest req) {
        return service.create(user, festivalId, req);
    }

    @PutMapping("/api/ops/performances/{id}")
    public LineupService.PerformanceView update(AuthUser user, @PathVariable UUID id, @Valid @RequestBody LineupService.SaveRequest req) {
        return service.update(user, id, req);
    }

    @PostMapping("/api/ops/performances/{id}/delay")
    public List<LineupService.PerformanceView> delay(AuthUser user, @PathVariable UUID id, @Valid @RequestBody LineupService.DelayRequest req) {
        return service.delay(user, id, req);
    }

    @PostMapping("/api/ops/performances/{id}/cancel")
    public LineupService.PerformanceView cancel(AuthUser user, @PathVariable UUID id, @Valid @RequestBody(required = false) LineupService.NoteRequest req) {
        return service.cancel(user, id, req);
    }

    @PostMapping("/api/ops/performances/{id}/restore")
    public LineupService.PerformanceView restore(AuthUser user, @PathVariable UUID id) { return service.restore(user, id); }

    @DeleteMapping("/api/ops/performances/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(AuthUser user, @PathVariable UUID id) { service.delete(user, id); }

    @PutMapping("/api/ops/festivals/{festivalId}/notice")
    public LineupService.LineupView notice(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody LineupService.NoticeRequest req) {
        return service.setNotice(user, festivalId, req);
    }
}
