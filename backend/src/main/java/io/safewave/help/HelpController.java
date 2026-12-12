package io.safewave.help;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
public class HelpController {
    private final HelpService service;

    public HelpController(HelpService service) { this.service = service; }

    @PostMapping("/api/festivals/{festivalId}/help")
    @ResponseStatus(HttpStatus.CREATED)
    public HelpDtos.MyHelpRequest create(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody HelpDtos.CreateRequest req) {
        return service.create(user, festivalId, req);
    }

    @GetMapping("/api/me/help")
    public List<HelpDtos.MyHelpRequest> mine(AuthUser user) { return service.mine(user); }

    @GetMapping("/api/me/help/{id}")
    public HelpDtos.MyHelpRequest mine(AuthUser user, @PathVariable UUID id) { return service.myRequest(user, id); }

    @GetMapping("/api/ops/festivals/{festivalId}/help")
    public List<HelpDtos.OpsHelpRequest> list(AuthUser user, @PathVariable UUID festivalId, @RequestParam(required = false) HelpStatus status) {
        return service.list(user, festivalId, status);
    }

    @PostMapping("/api/ops/help/{id}/assign")
    public HelpDtos.OpsHelpRequest assign(AuthUser user, @PathVariable UUID id, @RequestBody HelpDtos.AssignRequest req) {
        return service.assign(user, id, req);
    }

    @PostMapping("/api/ops/help/{id}/resolve")
    public HelpDtos.OpsHelpRequest resolve(AuthUser user, @PathVariable UUID id, @Valid @RequestBody HelpDtos.ResolveRequest req) {
        return service.resolve(user, id, req.note());
    }

    @PostMapping("/api/ops/help/{id}/message")
    public HelpDtos.OpsHelpRequest message(AuthUser user, @PathVariable UUID id, @Valid @RequestBody HelpDtos.MessageRequest req) {
        return service.message(user, id, req.message());
    }
}
