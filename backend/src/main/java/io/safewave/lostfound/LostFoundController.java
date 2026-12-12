package io.safewave.lostfound;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.UUID;

@RestController
public class LostFoundController {
    private final LostFoundService service;

    public LostFoundController(LostFoundService service) { this.service = service; }

    public record MatchRequest(@NotNull UUID lostId, @NotNull UUID foundId) {}

    public record StatusRequest(@NotNull LostFoundStatus status) {}

    @PostMapping(path = "/api/festivals/{festivalId}/lost-found", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public LostFoundService.ItemView create(AuthUser user, @PathVariable UUID festivalId, @RequestParam LostFoundKind kind,
                                            @RequestParam String title, @RequestParam(required = false) String description,
                                            @RequestParam(required = false) UUID zoneId,
                                            @RequestPart(required = false) MultipartFile photo) {
        return service.create(user, festivalId, kind, title, description, zoneId, photo);
    }

    @GetMapping("/api/me/lost-found")
    public List<LostFoundService.ItemView> mine(AuthUser user) { return service.mine(user); }

    @GetMapping("/api/ops/festivals/{festivalId}/lost-found")
    public LostFoundService.OpsView ops(AuthUser user, @PathVariable UUID festivalId) { return service.opsList(user, festivalId); }

    @PostMapping("/api/ops/lost-found/match")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void match(AuthUser user, @Valid @RequestBody MatchRequest req) { service.match(user, req.lostId(), req.foundId()); }

    @PatchMapping("/api/ops/lost-found/{id}")
    public LostFoundService.ItemView status(AuthUser user, @PathVariable UUID id, @Valid @RequestBody StatusRequest req) {
        return service.setStatus(user, id, req.status());
    }
}
