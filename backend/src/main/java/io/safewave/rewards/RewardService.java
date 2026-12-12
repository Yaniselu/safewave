package io.safewave.rewards;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.rewards.RewardCatalog.Badge;
import io.safewave.rewards.RewardCatalog.Item;
import io.safewave.rewards.RewardCatalog.ItemKind;
import io.safewave.rewards.RewardCatalog.Mission;
import io.safewave.rewards.RewardCatalog.PrizeKind;
import io.safewave.rewards.RewardCatalog.Slice;
import io.safewave.rewards.RewardDtos.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.*;

/**
 * Daily check-in streak, the daily wheel, missions, badges and the shop.
 *
 * <p>Every change to a wallet runs in one transaction that first locks the wallet row
 * ({@code SELECT ... FOR UPDATE}), so double taps and parallel requests cannot spin twice or
 * spend the same points twice. The wheel is drawn on the server with {@link SecureRandom}; the
 * app only animates the result. Days follow festival time (Europe/Bucharest).
 */
@Service
public class RewardService {
    static final ZoneId TZ = ZoneId.of("Europe/Bucharest");
    private static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private final JdbcTemplate jdbc;
    private final AuditService audit;
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;

    @Autowired
    public RewardService(JdbcTemplate jdbc, AuditService audit) {
        this(jdbc, audit, Clock.systemUTC());
    }

    RewardService(JdbcTemplate jdbc, AuditService audit, Clock clock) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.clock = clock;
    }

    LocalDate today() { return LocalDate.now(clock.withZone(TZ)); }

    // ───────────────────────────────────────────── state

    @Transactional
    public RewardsState state(UUID userId) {
        Wallet w = lock(userId);
        // A ticket can be linked from another screen; award its badge here too.
        List<BadgeEarned> fresh = new ArrayList<>();
        if (hasTicket(userId)) award(userId, w, Badge.TICKET_HOLDER, fresh);
        settle(userId, w, fresh);
        return view(userId, w);
    }

    // ───────────────────────────────────────────── check-in

    @Transactional
    public CheckInResult checkIn(UUID userId) {
        Wallet w = lock(userId);
        LocalDate today = today();
        if (today.equals(w.lastCheckIn)) throw new ApiException(HttpStatus.CONFLICT, "already_checked_in", "You already checked in today. Come back tomorrow!");

        boolean shieldUsed = false;
        if (w.lastCheckIn != null && w.lastCheckIn.equals(today.minusDays(1))) {
            w.streak++;
        } else if (w.lastCheckIn != null && w.lastCheckIn.equals(today.minusDays(2)) && w.shields > 0 && w.streak > 0) {
            // Missed exactly one day: a shield keeps the streak going.
            w.shields--;
            w.streak++;
            shieldUsed = true;
        } else {
            w.streak = 1;
        }
        w.bestStreak = Math.max(w.bestStreak, w.streak);
        w.lastCheckIn = today;

        int points = RewardCatalog.checkInPoints(w.streak);
        int credited = credit(userId, w, points, "CHECK_IN", "Day " + w.streak);
        List<BadgeEarned> badges = new ArrayList<>();
        completeMission(userId, w, Mission.CHECK_IN, today, badges);
        award(userId, w, Badge.FIRST_STEPS, badges);
        if (w.streak >= 3) award(userId, w, Badge.STREAK_3, badges);
        if (w.streak >= 7) award(userId, w, Badge.STREAK_7, badges);
        if (w.streak >= 14) award(userId, w, Badge.STREAK_14, badges);
        settle(userId, w, badges);
        return new CheckInResult(w.streak, points, credited, shieldUsed, badges, view(userId, w));
    }

    // ───────────────────────────────────────────── wheel

    @Transactional
    public SpinResult spin(UUID userId) {
        Wallet w = lock(userId);
        LocalDate today = today();
        boolean free = !today.equals(w.lastFreeSpin);
        if (!free && w.bonusSpins <= 0) {
            throw new ApiException(HttpStatus.CONFLICT, "no_spins", "No spins left today. A new free spin unlocks at midnight.");
        }
        if (free) w.lastFreeSpin = today; else w.bonusSpins--;
        w.spinsTotal++;

        int index = RewardCatalog.draw(random);
        Slice slice = RewardCatalog.WHEEL.get(index);
        List<BadgeEarned> badges = new ArrayList<>();
        int credited = 0;
        String message;
        VoucherView voucher = null;
        switch (slice.kind()) {
            case POINTS -> {
                credited = credit(userId, w, slice.points(), "SPIN", slice.id());
                message = credited < slice.points()
                        ? "You won " + slice.points() + " points, but your wallet is full (" + RewardCatalog.WALLET_MAX + " max). Spend some in the shop!"
                        : "You won " + slice.points() + " points!";
                if (slice.points() >= 100) award(userId, w, Badge.LUCKY, badges);
                if ("jackpot".equals(slice.id())) award(userId, w, Badge.JACKPOT, badges);
            }
            case EXTRA_SPIN -> {
                if (w.bonusSpins < RewardCatalog.MAX_BONUS_SPINS) { w.bonusSpins++; message = "Free extra spin! Go again."; }
                else message = "Extra spin, but you already hold the most. Use them first!";
            }
            case STREAK_SHIELD -> {
                if (w.shields < RewardCatalog.MAX_SHIELDS) { w.shields++; message = "A streak shield! Miss a day without losing your streak."; }
                else { credited = credit(userId, w, 25, "SPIN", "shield_full"); message = "Shield slots are full, so you got 25 points instead."; }
            }
            case VOUCHER -> {
                Item item = RewardCatalog.item(slice.item()).orElseThrow();
                if (activeCount(userId, item.id()) < item.limit()) {
                    voucher = issue(userId, item, 0);
                    message = "You won a voucher: " + item.name() + ". Find it under Shop → My vouchers.";
                } else {
                    credited = credit(userId, w, 50, "SPIN", "voucher_full");
                    message = "You already hold this voucher, so you got 50 points instead.";
                }
            }
            default -> message = slice.label() + ". Better luck tomorrow!";
        }
        ledger(userId, 0, "SPIN_RESULT", slice.id());
        completeMission(userId, w, Mission.SPIN, today, badges);
        if (w.spinsTotal >= 10) award(userId, w, Badge.SPINNER, badges);
        settle(userId, w, badges);
        return new SpinResult(index, slice.id(), slice.kind() != PrizeKind.NOTHING, credited, message, voucher, badges, view(userId, w));
    }

    // ───────────────────────────────────────────── missions

    /** Missions the app reports (map and route). Idempotent per day. */
    @Transactional
    public RewardsState reportActivity(UUID userId, String key) {
        Mission m = Mission.clientReported(key).orElseThrow(() -> ApiException.badRequest("Unknown activity"));
        Wallet w = lock(userId);
        List<BadgeEarned> badges = new ArrayList<>();
        boolean done = completeMission(userId, w, m, today(), badges);
        if (done && m == Mission.PLAN_ROUTE && countMission(userId, Mission.PLAN_ROUTE) >= 5) award(userId, w, Badge.NAVIGATOR, badges);
        settle(userId, w, badges);
        return view(userId, w);
    }

    /**
     * Called after Velo answers, in its own transaction. The caller ignores failures, so a
     * rewards problem can't break the assistant.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordVelo(UUID userId) {
        Wallet w = lock(userId);
        List<BadgeEarned> badges = new ArrayList<>();
        if (completeMission(userId, w, Mission.ASK_VELO, today(), badges) && countMission(userId, Mission.ASK_VELO) >= 3) {
            award(userId, w, Badge.VELO_FRIEND, badges);
        }
        settle(userId, w, badges);
    }

    // ───────────────────────────────────────────── shop

    @Transactional
    public PurchaseResult buy(UUID userId, String itemId) {
        Item item = RewardCatalog.item(itemId).orElseThrow(() -> ApiException.notFound("Item"));
        Wallet w = lock(userId);
        switch (item.kind()) {
            case FRAME -> { if (ownsItem(userId, item.id())) throw ApiException.conflict("You already own this frame."); }
            case POWER_UP -> {
                int held = item.id().equals("STREAK_SHIELD") ? w.shields : w.bonusSpins;
                if (held >= item.limit()) throw ApiException.conflict("You can hold at most " + item.limit() + ". Use one first.");
            }
            case VOUCHER -> {
                if (activeCount(userId, item.id()) >= item.limit()) throw ApiException.conflict("You already have this voucher. Use it first.");
            }
        }
        if (w.balance < item.cost()) {
            throw new ApiException(HttpStatus.CONFLICT, "not_enough_points", "You need " + (item.cost() - w.balance) + " more points for this.");
        }
        w.balance -= item.cost();
        w.lifetimeSpent += item.cost();
        ledger(userId, -item.cost(), "PURCHASE", item.id());

        VoucherView voucher = null;
        switch (item.kind()) {
            case FRAME -> { record(userId, item, null); w.frame = item.id(); }
            case POWER_UP -> {
                record(userId, item, null);
                if (item.id().equals("STREAK_SHIELD")) w.shields++; else w.bonusSpins++;
            }
            case VOUCHER -> voucher = issue(userId, item, item.cost());
        }
        List<BadgeEarned> badges = new ArrayList<>();
        award(userId, w, Badge.FIRST_PURCHASE, badges);
        if (w.lifetimeSpent >= 1500) award(userId, w, Badge.BIG_SPENDER, badges);
        settle(userId, w, badges);
        audit.record(userId, "REWARD_PURCHASE", "reward", null, item.id());
        return new PurchaseResult(item.id(), voucher, badges, view(userId, w));
    }

    @Transactional
    public RewardsState equip(UUID userId, String frameId) {
        Wallet w = lock(userId);
        if (frameId == null || frameId.isBlank()) {
            w.frame = null;
        } else {
            Item item = RewardCatalog.item(frameId).filter(i -> i.kind() == ItemKind.FRAME).orElseThrow(() -> ApiException.notFound("Frame"));
            if (!ownsItem(userId, item.id())) throw ApiException.forbidden();
            w.frame = item.id();
        }
        save(w);
        return view(userId, w);
    }

    /** Staff check a voucher code at the stand; each code works once. */
    @Transactional
    public RedeemResult redeem(UUID staffId, String rawCode) {
        String code = rawCode == null ? "" : rawCode.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        if (code.length() != 8) throw ApiException.badRequest("Voucher codes have 8 characters.");
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT p.id, p.item, p.status, p.redeemed_at, u.display_name FROM reward_purchases p JOIN users u ON u.id = p.user_id WHERE p.code = ? FOR UPDATE OF p", code);
        if (rows.isEmpty()) throw ApiException.notFound("Voucher");
        Map<String, Object> r = rows.getFirst();
        Item item = RewardCatalog.item((String) r.get("item")).orElseThrow();
        String holder = (String) r.get("display_name");
        if (!"ACTIVE".equals(r.get("status"))) {
            return new RedeemResult(false, item.name(), holder, "This voucher was already used.", toInstant(r.get("redeemed_at")));
        }
        Instant now = clock.instant();
        jdbc.update("UPDATE reward_purchases SET status = 'REDEEMED', redeemed_at = ?, redeemed_by = ? WHERE id = ?", Timestamp.from(now), staffId, r.get("id"));
        audit.record(staffId, "VOUCHER_REDEEMED", "reward", (UUID) r.get("id"), item.id());
        return new RedeemResult(true, item.name(), holder, "Valid. Hand over: " + item.name() + ".", now);
    }

    /** The equipped avatar frame of each user (for profile and lists). */
    public Optional<String> frameOf(UUID userId) {
        return jdbc.query("SELECT equipped_frame FROM reward_wallets WHERE user_id = ?", rs -> rs.next() ? Optional.ofNullable(rs.getString(1)) : Optional.empty(), userId);
    }

    // ───────────────────────────────────────────── internals

    static final class Wallet {
        int balance, lifetimeEarned, lifetimeSpent, streak, bestStreak, bonusSpins, shields, spinsTotal;
        LocalDate lastCheckIn, lastFreeSpin;
        String frame;
        UUID userId;
    }

    private Wallet lock(UUID userId) {
        jdbc.update("INSERT INTO reward_wallets (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING", userId);
        return jdbc.queryForObject("SELECT * FROM reward_wallets WHERE user_id = ? FOR UPDATE", (rs, i) -> {
            Wallet w = new Wallet();
            w.userId = userId;
            w.balance = rs.getInt("balance");
            w.lifetimeEarned = rs.getInt("lifetime_earned");
            w.lifetimeSpent = rs.getInt("lifetime_spent");
            w.streak = rs.getInt("streak");
            w.bestStreak = rs.getInt("best_streak");
            w.bonusSpins = rs.getInt("bonus_spins");
            w.shields = rs.getInt("streak_shields");
            w.spinsTotal = rs.getInt("spins_total");
            Date ci = rs.getDate("last_check_in"), fs = rs.getDate("last_free_spin");
            w.lastCheckIn = ci == null ? null : ci.toLocalDate();
            w.lastFreeSpin = fs == null ? null : fs.toLocalDate();
            w.frame = rs.getString("equipped_frame");
            return w;
        }, userId);
    }

    /** Wallet-wide badges, then persist. Call at the end of every change. */
    private void settle(UUID userId, Wallet w, List<BadgeEarned> badges) {
        if (w.balance >= RewardCatalog.WALLET_MAX) award(userId, w, Badge.MAXED_OUT, badges);
        save(w);
    }

    private void save(Wallet w) {
        jdbc.update("""
                UPDATE reward_wallets SET balance = ?, lifetime_earned = ?, lifetime_spent = ?, streak = ?, best_streak = ?,
                  last_check_in = ?, last_free_spin = ?, bonus_spins = ?, streak_shields = ?, spins_total = ?, equipped_frame = ?, updated_at = now()
                WHERE user_id = ?""",
                w.balance, w.lifetimeEarned, w.lifetimeSpent, w.streak, w.bestStreak,
                w.lastCheckIn == null ? null : Date.valueOf(w.lastCheckIn), w.lastFreeSpin == null ? null : Date.valueOf(w.lastFreeSpin),
                w.bonusSpins, w.shields, w.spinsTotal, w.frame, w.userId);
    }

    /** Adds points up to the wallet limit; returns what was actually credited. */
    private int credit(UUID userId, Wallet w, int points, String reason, String detail) {
        int room = Math.max(0, RewardCatalog.WALLET_MAX - w.balance);
        int credited = Math.min(room, points);
        w.balance += credited;
        w.lifetimeEarned += credited;
        if (points > 0) ledger(userId, credited, reason, detail);
        return credited;
    }

    private void ledger(UUID userId, int delta, String reason, String detail) {
        jdbc.update("INSERT INTO reward_ledger (id, user_id, delta, reason, detail) VALUES (?, ?, ?, ?, ?)", UUID.randomUUID(), userId, delta, reason, detail);
    }

    private void award(UUID userId, Wallet w, Badge badge, List<BadgeEarned> out) {
        int added = jdbc.update("INSERT INTO reward_badges (user_id, badge) VALUES (?, ?) ON CONFLICT DO NOTHING", userId, badge.name());
        if (added == 0) return;
        credit(userId, w, RewardCatalog.BADGE_BONUS, "BADGE", badge.name());
        out.add(new BadgeEarned(badge.name(), badge.title, badge.icon));
    }

    /** Marks a mission done today; pays its points and the all-missions bonus. False if already done. */
    private boolean completeMission(UUID userId, Wallet w, Mission m, LocalDate day, List<BadgeEarned> badges) {
        int added = jdbc.update("INSERT INTO reward_missions (user_id, day, mission) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", userId, Date.valueOf(day), m.name());
        if (added == 0) return false;
        if (m.points > 0) credit(userId, w, m.points, "MISSION", m.name());
        Integer done = jdbc.queryForObject("SELECT count(*) FROM reward_missions WHERE user_id = ? AND day = ?", Integer.class, userId, Date.valueOf(day));
        if (done != null && done == Mission.values().length) {
            credit(userId, w, RewardCatalog.ALL_MISSIONS_BONUS, "ALL_MISSIONS", day.toString());
            Integer fullDays = jdbc.queryForObject("SELECT count(*) FROM reward_ledger WHERE user_id = ? AND reason = 'ALL_MISSIONS'", Integer.class, userId);
            if (fullDays != null && fullDays >= 3) award(userId, w, Badge.COMPLETIONIST, badges);
        }
        return true;
    }

    private int countMission(UUID userId, Mission m) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM reward_missions WHERE user_id = ? AND mission = ?", Integer.class, userId, m.name());
        return n == null ? 0 : n;
    }

    private boolean hasTicket(UUID userId) {
        Boolean b = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM festival_tickets WHERE user_id = ?)", Boolean.class, userId);
        return Boolean.TRUE.equals(b);
    }

    private boolean ownsItem(UUID userId, String item) {
        Boolean b = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM reward_purchases WHERE user_id = ? AND item = ?)", Boolean.class, userId, item);
        return Boolean.TRUE.equals(b);
    }

    private int activeCount(UUID userId, String item) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM reward_purchases WHERE user_id = ? AND item = ? AND status = 'ACTIVE'", Integer.class, userId, item);
        return n == null ? 0 : n;
    }

    private void record(UUID userId, Item item, String code) {
        jdbc.update("INSERT INTO reward_purchases (id, user_id, item, cost, code) VALUES (?, ?, ?, ?, ?)", UUID.randomUUID(), userId, item.id(), item.cost(), code);
    }

    private VoucherView issue(UUID userId, Item item, int cost) {
        for (int attempt = 0; attempt < 5; attempt++) {
            String code = newCode();
            UUID id = UUID.randomUUID();
            int n = jdbc.update("INSERT INTO reward_purchases (id, user_id, item, cost, code) VALUES (?, ?, ?, ?, ?) ON CONFLICT (code) DO NOTHING", id, userId, item.id(), cost, code);
            if (n == 1) return new VoucherView(id, item.id(), item.name(), item.description(), item.icon(), item.accent(), code, "ACTIVE", clock.instant(), null);
        }
        throw new IllegalStateException("Could not generate a unique voucher code");
    }

    private String newCode() {
        StringBuilder sb = new StringBuilder(8);
        for (int i = 0; i < 8; i++) sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
        return sb.toString();
    }

    private static Instant toInstant(Object o) {
        return o instanceof Timestamp t ? t.toInstant() : o instanceof java.time.OffsetDateTime odt ? odt.toInstant() : null;
    }

    private RewardsState view(UUID userId, Wallet w) {
        LocalDate today = today();
        boolean freeSpin = !today.equals(w.lastFreeSpin);
        boolean checkedIn = today.equals(w.lastCheckIn);
        // The streak only counts as alive if it can still be continued today.
        boolean alive = w.lastCheckIn != null && (!w.lastCheckIn.isBefore(today.minusDays(1))
                || (w.shields > 0 && w.lastCheckIn.equals(today.minusDays(2))));
        int streak = alive ? w.streak : 0;
        Instant nextReset = ZonedDateTime.of(today.plusDays(1).atStartOfDay(), TZ).toInstant();

        Set<String> doneToday = new HashSet<>(jdbc.queryForList("SELECT mission FROM reward_missions WHERE user_id = ? AND day = ?", String.class, userId, Date.valueOf(today)));
        List<MissionView> missions = Arrays.stream(Mission.values())
                .map(m -> new MissionView(m.name(), m.title, m.description, m == Mission.CHECK_IN ? RewardCatalog.checkInPoints(checkedIn ? w.streak : streak + 1) : m.points, m.icon, doneToday.contains(m.name())))
                .toList();

        Map<String, Instant> earned = new HashMap<>();
        jdbc.query("SELECT badge, earned_at FROM reward_badges WHERE user_id = ?", rs -> { earned.put(rs.getString(1), rs.getTimestamp(2).toInstant()); }, userId);
        List<BadgeView> badges = Arrays.stream(Badge.values())
                .map(b -> new BadgeView(b.name(), b.title, b.description, b.icon, earned.get(b.name())))
                .toList();

        List<SliceView> wheel = RewardCatalog.WHEEL.stream()
                .map(s -> new SliceView(s.id(), s.label(), s.kind().name(), s.points(), s.weight() / 10.0, s.color()))
                .toList();

        Set<String> ownedFrames = new HashSet<>(jdbc.queryForList("SELECT DISTINCT item FROM reward_purchases WHERE user_id = ? AND item LIKE 'FRAME_%'", String.class, userId));
        Map<String, Integer> active = new HashMap<>();
        jdbc.query("SELECT item, count(*) FROM reward_purchases WHERE user_id = ? AND status = 'ACTIVE' AND code IS NOT NULL GROUP BY item",
                rs -> { active.put(rs.getString(1), rs.getInt(2)); }, userId);
        List<ShopItemView> shop = RewardCatalog.SHOP.stream().map(i -> {
            int held = switch (i.kind()) {
                case FRAME -> ownedFrames.contains(i.id()) ? 1 : 0;
                case POWER_UP -> i.id().equals("STREAK_SHIELD") ? w.shields : w.bonusSpins;
                case VOUCHER -> active.getOrDefault(i.id(), 0);
            };
            return new ShopItemView(i.id(), i.kind().name(), i.name(), i.description(), i.cost(), i.icon(), i.accent(), held, i.limit());
        }).toList();

        List<VoucherView> vouchers = jdbc.query(
                "SELECT id, item, code, status, created_at, redeemed_at FROM reward_purchases WHERE user_id = ? AND code IS NOT NULL ORDER BY created_at DESC LIMIT 20",
                (rs, n) -> {
                    Item it = RewardCatalog.item(rs.getString("item")).orElse(null);
                    if (it == null) return null;
                    Timestamp red = rs.getTimestamp("redeemed_at");
                    return new VoucherView(rs.getObject("id", UUID.class), it.id(), it.name(), it.description(), it.icon(), it.accent(),
                            rs.getString("code"), rs.getString("status"), rs.getTimestamp("created_at").toInstant(), red == null ? null : red.toInstant());
                }, userId).stream().filter(Objects::nonNull).toList();

        List<LedgerView> history = jdbc.query(
                "SELECT delta, reason, detail, created_at FROM reward_ledger WHERE user_id = ? AND delta <> 0 ORDER BY created_at DESC LIMIT 15",
                (rs, n) -> new LedgerView(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()), userId);

        return new RewardsState(w.balance, RewardCatalog.WALLET_MAX, w.lifetimeEarned, streak, w.bestStreak, checkedIn,
                freeSpin, w.bonusSpins, w.shields, nextReset, w.frame, missions, badges, wheel, shop, vouchers, history);
    }
}
