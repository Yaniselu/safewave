package io.safewave.rewards;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.random.RandomGenerator;

/**
 * Everything the rewards system can give or sell, defined in code so the odds are reviewable in
 * one place and shown to participants as-is (see {@link #wheelOdds()}).
 */
public final class RewardCatalog {
    private RewardCatalog() {}

    /** Most points a wallet can hold. Anything earned above it is lost, so points get spent. */
    public static final int WALLET_MAX = 2000;
    /** Most streak shields and bonus spins one person can hold at a time. */
    public static final int MAX_SHIELDS = 2;
    public static final int MAX_BONUS_SPINS = 3;
    /** Points for each newly earned badge. */
    public static final int BADGE_BONUS = 25;
    /** Extra points for finishing every daily mission. */
    public static final int ALL_MISSIONS_BONUS = 25;

    /** Points for today's check-in: 10 on day one, +5 per streak day, up to 40 from day seven. */
    public static int checkInPoints(int streak) {
        return 10 + 5 * Math.min(6, Math.max(0, streak - 1));
    }

    // ───────────────────────────────────────────── wheel

    public enum PrizeKind { NOTHING, POINTS, EXTRA_SPIN, STREAK_SHIELD, VOUCHER }

    /**
     * One slice of the wheel. Slices are drawn the same size, but the chance of each is its
     * weight out of 1000; more than a third of spins win nothing.
     */
    public record Slice(String id, String label, PrizeKind kind, int points, int weight, String color, String item) {}

    public static final List<Slice> WHEEL = List.of(
            new Slice("p10", "10", PrizeKind.POINTS, 10, 200, "#2fe09b", null),
            new Slice("none1", "Try again tomorrow", PrizeKind.NOTHING, 0, 160, "#2a2b31", null),
            new Slice("p25", "25", PrizeKind.POINTS, 25, 150, "#3aa0ff", null),
            new Slice("shield", "Streak shield", PrizeKind.STREAK_SHIELD, 0, 40, "#8e7dff", null),
            new Slice("p50", "50", PrizeKind.POINTS, 50, 90, "#ffd166", null),
            new Slice("none2", "So close", PrizeKind.NOTHING, 0, 120, "#2a2b31", null),
            new Slice("p100", "100", PrizeKind.POINTS, 100, 45, "#ff8a3d", null),
            new Slice("spin", "Spin again", PrizeKind.EXTRA_SPIN, 0, 50, "#22b8cf", null),
            new Slice("p250", "250", PrizeKind.POINTS, 250, 15, "#ff4fd8", null),
            new Slice("none3", "No luck", PrizeKind.NOTHING, 0, 100, "#2a2b31", null),
            new Slice("water", "Free water", PrizeKind.VOUCHER, 0, 25, "#4fd8ff", "VOUCHER_WATER"),
            new Slice("jackpot", "Jackpot 500", PrizeKind.POINTS, 500, 5, "#d6f33c", null));

    static {
        int total = WHEEL.stream().mapToInt(Slice::weight).sum();
        if (total != 1000) throw new IllegalStateException("Wheel weights must add up to 1000, got " + total);
    }

    /** Weighted draw; returns the slice index. */
    public static int draw(RandomGenerator random) {
        int r = random.nextInt(1000);
        for (int i = 0; i < WHEEL.size(); i++) {
            r -= WHEEL.get(i).weight();
            if (r < 0) return i;
        }
        return 0;
    }

    // ───────────────────────────────────────────── shop

    public enum ItemKind { FRAME, POWER_UP, VOUCHER }

    /**
     * @param limit how many one person may hold at once (vouchers: active ones; frames: 1).
     */
    public record Item(String id, ItemKind kind, String name, String description, int cost, int limit, String icon, String accent) {}

    public static final List<Item> SHOP = List.of(
            new Item("FRAME_NEON", ItemKind.FRAME, "Neon frame", "A lime glow around your profile photo.", 300, 1, "sparkles", "#d6f33c"),
            new Item("FRAME_WAVE", ItemKind.FRAME, "Wave frame", "Ocean blues, straight from Costinești beach.", 500, 1, "waves", "#3aa0ff"),
            new Item("FRAME_SUNSET", ItemKind.FRAME, "Sunset frame", "Pink to orange, like the last set of the night.", 650, 1, "sunset", "#ff7a59"),
            new Item("FRAME_GOLD", ItemKind.FRAME, "Gold frame", "For the true regulars. Shows on your profile.", 1200, 1, "crown", "#ffd166"),
            new Item("STREAK_SHIELD", ItemKind.POWER_UP, "Streak shield", "Miss a day without losing your streak. Used automatically.", 250, MAX_SHIELDS, "shield-check", "#8e7dff"),
            new Item("EXTRA_SPIN", ItemKind.POWER_UP, "Extra spin", "One more turn of the wheel today.", 150, MAX_BONUS_SPINS, "rotate-cw", "#22b8cf"),
            new Item("VOUCHER_WATER", ItemKind.VOUCHER, "Free water", "One 0.5 l bottle at any water point.", 400, 2, "droplet", "#4fd8ff"),
            new Item("VOUCHER_CHARGE", ItemKind.VOUCHER, "Phone charging, 1 h", "A locker with a charger at the Info point.", 550, 1, "battery-charging", "#2fe09b"),
            new Item("VOUCHER_MERCH", ItemKind.VOUCHER, "10% off merch", "At the official merch stand, one purchase.", 800, 1, "shirt", "#ff4fd8"),
            new Item("VOUCHER_FASTLANE", ItemKind.VOUCHER, "Fast lane entry", "Skip the queue once at Gate A.", 1500, 1, "zap", "#ffd166"));

    public static Optional<Item> item(String id) {
        return SHOP.stream().filter(i -> i.id().equals(id)).findFirst();
    }

    // ───────────────────────────────────────────── badges & missions

    public enum Badge {
        FIRST_STEPS("First steps", "Check in for the first time", "footprints"),
        STREAK_3("On a roll", "Check in 3 days in a row", "flame"),
        STREAK_7("Festival week", "Check in 7 days in a row", "flame-kindling"),
        STREAK_14("Unstoppable", "Check in 14 days in a row", "trophy"),
        SPINNER("Spinner", "Spin the wheel 10 times", "rotate-cw"),
        LUCKY("Lucky", "Win 100 points or more in one spin", "clover"),
        JACKPOT("Jackpot", "Hit the jackpot on the wheel", "gem"),
        NAVIGATOR("Navigator", "Plan 5 walking routes", "navigation"),
        VELO_FRIEND("Velo's friend", "Ask Velo AI on 3 different days", "sparkles"),
        COMPLETIONIST("Completionist", "Finish all daily missions on 3 days", "list-checks"),
        FIRST_PURCHASE("First buy", "Buy something in the shop", "shopping-bag"),
        BIG_SPENDER("Big spender", "Spend 1,500 points in total", "wallet"),
        MAXED_OUT("Full wallet", "Reach the 2,000 point limit", "battery-full"),
        TICKET_HOLDER("Verified fan", "Link your festival ticket", "ticket");

        public final String title, description, icon;
        Badge(String title, String description, String icon) { this.title = title; this.description = description; this.icon = icon; }
    }

    /**
     * Daily missions. Map and route missions are reported by the app; they are worth little and
     * count once a day, so tampering gains almost nothing. Velo is recorded by the server.
     */
    public enum Mission {
        CHECK_IN("Check in", "Open your daily rewards", 0, "calendar-check"),
        SPIN("Spin the wheel", "Your free daily spin", 0, "rotate-cw"),
        VIEW_MAP("Check the crowd map", "See where it's busy right now", 10, "map"),
        PLAN_ROUTE("Plan a route", "Get walking directions anywhere", 15, "route"),
        ASK_VELO("Ask Velo AI", "Ask the assistant anything", 15, "sparkles");

        public final String title, description, icon;
        public final int points;
        Mission(String title, String description, int points, String icon) { this.title = title; this.description = description; this.points = points; this.icon = icon; }

        public static Optional<Mission> clientReported(String key) {
            return Arrays.stream(values()).filter(m -> m.name().equals(key) && (m == VIEW_MAP || m == PLAN_ROUTE)).findFirst();
        }
    }
}
