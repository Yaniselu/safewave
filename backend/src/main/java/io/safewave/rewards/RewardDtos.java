package io.safewave.rewards;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class RewardDtos {
    private RewardDtos() {}

    public record MissionView(String id, String title, String description, int points, String icon, boolean done) {}
    public record BadgeView(String id, String title, String description, String icon, Instant earnedAt) {}
    public record BadgeEarned(String id, String title, String icon) {}
    /** @param chance percent chance of this slice, as used by the server draw. */
    public record SliceView(String id, String label, String shortLabel, String kind, int points, double chance, String color, String icon) {}
    public record ShopItemView(String id, String kind, String group, String name, String description, String where, int cost, String icon, String accent, int held, int limit) {}
    public record VoucherView(UUID id, String item, String name, String description, String where, String icon, String accent, String code, String status,
                              Instant createdAt, Instant redeemedAt) {}
    public record LedgerView(int delta, String reason, String detail, Instant at) {}

    public record RewardsState(int balance, int max, int lifetimeEarned, int streak, int bestStreak, boolean checkedInToday,
                               boolean freeSpinAvailable, int bonusSpins, Instant nextResetAt, String equippedFrame,
                               List<MissionView> missions, List<BadgeView> badges, List<SliceView> wheel, List<ShopItemView> shop,
                               List<VoucherView> vouchers, List<LedgerView> history) {}

    public record CheckInResult(int streak, int points, int credited, List<BadgeEarned> badges, RewardsState state) {}
    /** @param index slice index the wheel must stop on. */
    public record SpinResult(int index, String sliceId, boolean won, int credited, String message, VoucherView voucher,
                             List<BadgeEarned> badges, RewardsState state) {}
    public record PurchaseResult(String item, VoucherView voucher, List<BadgeEarned> badges, RewardsState state) {}
    public record RedeemResult(boolean valid, String item, String holder, String message, Instant redeemedAt) {}

    public record Activity(String mission) {}
    public record Equip(String frame) {}
    public record Redeem(String code) {}
}
