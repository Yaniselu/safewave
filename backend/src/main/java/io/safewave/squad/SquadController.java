package io.safewave.squad;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/squad")
public class SquadController {
    private final SquadService service;

    public SquadController(SquadService service) { this.service = service; }

    @GetMapping
    public SquadService.SquadView view(AuthUser user) { return service.view(user); }

    @PostMapping("/requests")
    public SquadService.SquadView add(AuthUser user, @Valid @RequestBody SquadService.AddRequest req) { return service.add(user, req); }

    @PostMapping("/requests/{id}/accept")
    public SquadService.SquadView accept(AuthUser user, @PathVariable UUID id) { return service.accept(user, id); }

    @DeleteMapping("/requests/{id}")
    public SquadService.SquadView dismiss(AuthUser user, @PathVariable UUID id) { return service.dismiss(user, id); }

    @DeleteMapping("/friends/{userId}")
    public SquadService.SquadView remove(AuthUser user, @PathVariable UUID userId) { return service.remove(user, userId); }

    @PutMapping("/sharing")
    public SquadService.SquadView sharing(AuthUser user, @Valid @RequestBody SquadService.SharingRequest req) { return service.sharing(user, req); }

    @PostMapping("/location")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void location(AuthUser user, @Valid @RequestBody SquadService.LocationRequest req) { service.location(user, req); }

    @PostMapping("/meetups")
    public SquadService.SquadView meetup(AuthUser user, @Valid @RequestBody SquadService.MeetupRequest req) { return service.meetup(user, req); }

    @DeleteMapping("/meetups/{id}")
    public SquadService.SquadView deleteMeetup(AuthUser user, @PathVariable UUID id) { return service.deleteMeetup(user, id); }
}
