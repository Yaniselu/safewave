package io.safewave.rewards;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.random.RandomGenerator;

/**
 * Everything the rewards system can give or sell, defined in code so the odds are reviewable in
 * one place and shown to participants as-is.
 */
public final class RewardCatalog {
    private RewardCatalog() {}

    /** Most points a wallet can hold. Anything earned above it is lost, so points get spent. */
    public static final int WALLET_MAX = 2000;
    /** Most bonus spins one person can hold at a time. */
    public static final int MAX_BONUS_SPINS = 3;
    /** Points for each newly earned badge. */
    public static final int BADGE_BONUS = 25;
    /** Extra points for finishing every daily mission. */
    public static final int ALL_MISSIONS_BONUS = 25;
    /** Points given instead of a voucher prize the person already holds. */
    public static final int VOUCHER_FALLBACK_POINTS = 50;

    /** Points for today's check-in: 10 on day one, +5 per streak day, up to 40 from day seven. */
    public static int checkInPoints(int streak) {
        return 10 + 5 * Math.min(6, Math.max(0, streak - 1));
    }

    // ───────────────────────────────────────────── wheel

    public enum PrizeKind { NOTHING, POINTS, EXTRA_SPIN, VOUCHER }

    /**
     * One slice of the wheel. Slices are drawn the same size, but the chance of each is its
     * weight out of 1000; more than a third of spins win nothing.
     *
     * @param label full name (odds list, result); @param short_ what fits on the wheel.
     */
    public record Slice(String id, String label, String short_, PrizeKind kind, int points, int weight, String color, String icon, String item) {}

    public static final List<Slice> WHEEL = List.of(
            new Slice("p20", "20 points", "20", PrizeKind.POINTS, 20, 190, "#ff5fa2", "coins", null),
            new Slice("none1", "No win this time", "No win", PrizeKind.NOTHING, 0, 150, null, "waves", null),
            new Slice("water", "Free water", "Water", PrizeKind.VOUCHER, 0, 40, "#36c5f0", "droplet", "VOUCHER_WATER"),
            new Slice("p50", "50 points", "50", PrizeKind.POINTS, 50, 110, "#ff8a3d", "coins", null),
            new Slice("none2", "So close", "No win", PrizeKind.NOTHING, 0, 120, null, "waves", null),
            new Slice("coffee", "Free coffee", "Coffee", PrizeKind.VOUCHER, 0, 25, "#ffb547", "coffee", "VOUCHER_COFFEE"),
            new Slice("p100", "100 points", "100", PrizeKind.POINTS, 100, 50, "#a46bff", "coins", null),
            new Slice("spin", "Spin again", "Again", PrizeKind.EXTRA_SPIN, 0, 60, "#2fe09b", "rotate-cw", null),
            new Slice("none3", "No luck", "No win", PrizeKind.NOTHING, 0, 110, null, "waves", null),
            new Slice("merch", "15% off official merch", "Merch", PrizeKind.VOUCHER, 0, 10, "#ff4d6d", "shirt", "VOUCHER_MERCH"),
            new Slice("p30", "30 points", "30", PrizeKind.POINTS, 30, 130, "#ffd23f", "coins", null),
            new Slice("vip", "Jackpot: VIP Lounge pass", "VIP", PrizeKind.VOUCHER, 0, 5, "#d6f33c", "crown", "VOUCHER_VIP"));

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
     * Something points buy. Vouchers are real perks at festival stands (single-use code checked
     * by staff); prices assume roughly 60-100 points for an active day.
     *
     * @param group where it is listed in the shop; @param where where it is redeemed.
     * @param limit how many one person may hold at once (vouchers: active ones; frames: 1).
     */
    public record Item(String id, ItemKind kind, String group, String name, String description, String where, int cost, int limit,
                       String icon, String accent) {}

    public static final List<Item> SHOP = List.of(
            new Item("VOUCHER_WATER", ItemKind.VOUCHER, "Food & drink", "Free water", "A cold 0.5 l bottle.", "Any water point", 150, 2, "droplet", "#36c5f0"),
            new Item("VOUCHER_COFFEE", ItemKind.VOUCHER, "Food & drink", "Free coffee", "Espresso, latte or iced coffee.", "Chill Garden café", 250, 1, "coffee", "#ffb547"),
            new Item("VOUCHER_LEMONADE", ItemKind.VOUCHER, "Food & drink", "Free lemonade", "Fresh, large cup.", "Any bar", 300, 1, "citrus", "#ffd23f"),
            new Item("VOUCHER_FOOD", ItemKind.VOUCHER, "Food & drink", "15 lei off food", "On any order of 30 lei or more.", "Food Corner", 450, 1, "utensils", "#ff8a3d"),
            new Item("VOUCHER_CHARGE", ItemKind.VOUCHER, "Comfort", "Phone charging, 1 h", "A locker with a fast charger.", "Info point", 300, 1, "battery-charging", "#2fe09b"),
            new Item("VOUCHER_LOCKER", ItemKind.VOUCHER, "Comfort", "Locker for the night", "Keep your bag safe until closing.", "Lockers at Gate A", 500, 1, "lock", "#8fb3ff"),
            new Item("VOUCHER_FASTLANE", ItemKind.VOUCHER, "Comfort", "Fast lane entry", "Skip the queue once.", "Gate A", 900, 1, "zap", "#d6f33c"),
            new Item("VOUCHER_PHOTO", ItemKind.VOUCHER, "Experiences", "Photo booth print", "Two printed photos to take home.", "Photo booth, Chill Garden", 350, 1, "camera", "#ff5fa2"),
            new Item("VOUCHER_MERCH", ItemKind.VOUCHER, "Experiences", "15% off official merch", "One purchase, any item.", "Merch stand", 600, 1, "shirt", "#ff4d6d"),
            new Item("VOUCHER_VIP", ItemKind.VOUCHER, "Experiences", "VIP Lounge pass", "One evening in the VIP Lounge by the Main Stage.", "VIP entrance, Main Stage", 1800, 1, "crown", "#d6f33c"),
            new Item("EXTRA_SPIN", ItemKind.POWER_UP, "Extras", "Extra spin", "One more turn of the wheel today.", "In the app", 120, MAX_BONUS_SPINS, "rotate-cw", "#2fe09b"),
            new Item("FRAME_NEON", ItemKind.FRAME, "Profile frames", "Neon frame", "A lime glow around your photo.", "Your profile", 200, 1, "sparkles", "#d6f33c"),
            new Item("FRAME_WAVE", ItemKind.FRAME, "Profile frames", "Wave frame", "Black Sea blues.", "Your profile", 350, 1, "waves", "#36c5f0"),
            new Item("FRAME_SUNSET", ItemKind.FRAME, "Profile frames", "Sunset frame", "Pink to orange, last set of the night.", "Your profile", 500, 1, "sunset", "#ff7a59"),
            new Item("FRAME_GOLD", ItemKind.FRAME, "Profile frames", "Gold frame", "For the true regulars.", "Your profile", 800, 1, "crown", "#ffd166"));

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
        JACKPOT("Jackpot", "Win the VIP Lounge pass on the wheel", "crown"),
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
