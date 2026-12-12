package io.safewave.safety;

import io.safewave.festival.FestivalDtos;
import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
public class SafetyController {
    private final SafetyService service;

    public SafetyController(SafetyService service) { this.service = service; }

    @GetMapping("/api/festivals/{festivalId}/closures")
    public List<FestivalDtos.ClosureView> closures(@PathVariable UUID festivalId) { return service.active(festivalId); }

    @PostMapping("/api/ops/festivals/{festivalId}/closures")
    @ResponseStatus(HttpStatus.CREATED)
    public FestivalDtos.ClosureView close(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody SafetyService.ClosureRequest req) {
        return service.close(user, festivalId, req);
    }

    @DeleteMapping("/api/ops/closures/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reopen(AuthUser user, @PathVariable UUID id) { service.reopen(user, id); }

    @PostMapping("/api/ops/festivals/{festivalId}/evacuation")
    public FestivalDtos.Evacuation start(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody SafetyService.EvacuationRequest req) {
        return service.startEvacuation(user, festivalId, req);
    }

    @DeleteMapping("/api/ops/festivals/{festivalId}/evacuation")
    public FestivalDtos.Evacuation end(AuthUser user, @PathVariable UUID festivalId) { return service.endEvacuation(user, festivalId); }
}
