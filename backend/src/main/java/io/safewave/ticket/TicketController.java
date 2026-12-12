package io.safewave.ticket;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
public class TicketController {
    private final TicketService service;

    public TicketController(TicketService service) { this.service = service; }

    @PostMapping("/api/festivals/{festivalId}/tickets/verify")
    public TicketService.TicketView verify(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody TicketService.VerifyRequest req) {
        return service.verify(user, festivalId, req.code());
    }

    @GetMapping("/api/me/tickets")
    public List<TicketService.TicketView> mine(AuthUser user) { return service.mine(user); }

    @GetMapping("/api/ops/festivals/{festivalId}/tickets/stats")
    public TicketService.TicketStats stats(AuthUser user, @PathVariable UUID festivalId) { return service.stats(user, festivalId); }

    @PostMapping("/api/ops/festivals/{festivalId}/tickets")
    public TicketService.ImportResult importCodes(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody TicketService.ImportRequest req) {
        return service.importCodes(user, festivalId, req);
    }
}
