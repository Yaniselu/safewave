package io.safewave.rewards;

import io.safewave.rewards.RewardDtos.*;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import org.springframework.web.bind.annotation.*;

@RestController
public class RewardController {
    private final RewardService rewards;
    private final RateLimiter limiter;

    public RewardController(RewardService rewards, RateLimiter limiter) {
        this.rewards = rewards;
        this.limiter = limiter;
    }

    @GetMapping("/api/me/rewards")
    public RewardsState state(AuthUser me) { return rewards.state(me.id()); }

    @PostMapping("/api/me/rewards/check-in")
    public CheckInResult checkIn(AuthUser me) {
        limiter.require("rw:" + me.id(), 20, 30);
        return rewards.checkIn(me.id());
    }

    @PostMapping("/api/me/rewards/spin")
    public SpinResult spin(AuthUser me) {
        limiter.require("rw:" + me.id(), 20, 30);
        return rewards.spin(me.id());
    }

    @PostMapping("/api/me/rewards/activity")
    public RewardsState activity(AuthUser me, @RequestBody Activity req) {
        limiter.require("rw:" + me.id(), 20, 30);
        return rewards.reportActivity(me.id(), req.mission());
    }

    @PostMapping("/api/me/rewards/shop/{item}")
    public PurchaseResult buy(AuthUser me, @PathVariable String item) {
        limiter.require("rw:" + me.id(), 20, 30);
        return rewards.buy(me.id(), item);
    }

    @PutMapping("/api/me/rewards/frame")
    public RewardsState equip(AuthUser me, @RequestBody Equip req) {
        return rewards.equip(me.id(), req.frame());
    }

    /** Staff at a stand check a participant's voucher code. */
    @PostMapping("/api/ops/rewards/redeem")
    public RedeemResult redeem(AuthUser me, @RequestBody Redeem req) {
        limiter.require("redeem:" + me.id(), 30, 60);
        return rewards.redeem(me.id(), req.code());
    }
}
