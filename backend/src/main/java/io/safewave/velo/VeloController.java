package io.safewave.velo;

import io.safewave.rewards.RewardService;
import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** Velo AI chat for signed-in participants (and staff). Rate-limited per user in the service. */
@RestController
@RequestMapping("/api")
public class VeloController {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(VeloController.class);
    private final VeloService velo;
    private final RewardService rewards;

    public VeloController(VeloService velo, RewardService rewards) {
        this.velo = velo;
        this.rewards = rewards;
    }

    @GetMapping("/velo/status")
    public VeloDtos.Status status() { return velo.status(); }

    @PostMapping("/festivals/{festivalId}/velo/chat")
    public VeloDtos.ChatResponse chat(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody VeloDtos.ChatRequest req) {
        VeloDtos.ChatResponse answer = velo.chat(user, festivalId, req);
        try {
            rewards.recordVelo(user.id());
        } catch (RuntimeException e) {
            log.warn("Could not record the Velo mission: {}", e.getMessage());
        }
        return answer;
    }
}
