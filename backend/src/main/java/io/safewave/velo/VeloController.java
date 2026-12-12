package io.safewave.velo;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** Velo AI chat for signed-in participants (and staff). Rate-limited per user in the service. */
@RestController
@RequestMapping("/api")
public class VeloController {
    private final VeloService velo;

    public VeloController(VeloService velo) { this.velo = velo; }

    @GetMapping("/velo/status")
    public VeloDtos.Status status() { return velo.status(); }

    @PostMapping("/festivals/{festivalId}/velo/chat")
    public VeloDtos.ChatResponse chat(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody VeloDtos.ChatRequest req) {
        return velo.chat(user, festivalId, req);
    }
}
