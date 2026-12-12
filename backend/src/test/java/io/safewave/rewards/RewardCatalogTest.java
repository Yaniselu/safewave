package io.safewave.rewards;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.*;

class RewardCatalogTest {

    @Test
    void wheelOddsAddUpAndManySpinsWinNothing() {
        int total = RewardCatalog.WHEEL.stream().mapToInt(RewardCatalog.Slice::weight).sum();
        assertEquals(1000, total);
        int nothing = RewardCatalog.WHEEL.stream().filter(s -> s.kind() == RewardCatalog.PrizeKind.NOTHING).mapToInt(RewardCatalog.Slice::weight).sum();
        assertTrue(nothing >= 300, "at least 30% of spins should win nothing");
        assertTrue(RewardCatalog.WHEEL.size() >= 10, "the wheel has many different slices");
    }

    @Test
    void drawFollowsTheWeights() {
        var random = new SplittableRandom(42);
        int[] hits = new int[RewardCatalog.WHEEL.size()];
        int n = 200_000;
        for (int i = 0; i < n; i++) hits[RewardCatalog.draw(random)]++;
        for (int i = 0; i < hits.length; i++) {
            double expected = RewardCatalog.WHEEL.get(i).weight() / 1000.0;
            assertEquals(expected, hits[i] / (double) n, 0.005, "slice " + RewardCatalog.WHEEL.get(i).id());
        }
    }

    @Test
    void expectedPointsPerSpinStayLow() {
        double ev = RewardCatalog.WHEEL.stream().mapToDouble(s -> s.points() * s.weight() / 1000.0).sum();
        assertTrue(ev < 30, "the wheel should be a bonus, not the main way to earn: " + ev);
    }

    @Test
    void checkInGrowsWithTheStreakAndCaps() {
        assertEquals(10, RewardCatalog.checkInPoints(1));
        assertEquals(15, RewardCatalog.checkInPoints(2));
        assertEquals(40, RewardCatalog.checkInPoints(7));
        assertEquals(40, RewardCatalog.checkInPoints(30));
    }

    @Test
    void everyShopItemIsAffordableUnderTheWalletLimit() {
        for (var item : RewardCatalog.SHOP) {
            assertTrue(item.cost() > 0 && item.cost() <= RewardCatalog.WALLET_MAX, item.id());
            assertTrue(item.limit() >= 1, item.id());
        }
        assertTrue(RewardCatalog.item("VOUCHER_WATER").isPresent());
    }

    @Test
    void onlyHarmlessMissionsCanBeReportedByTheApp() {
        assertTrue(RewardCatalog.Mission.clientReported("VIEW_MAP").isPresent());
        assertTrue(RewardCatalog.Mission.clientReported("PLAN_ROUTE").isPresent());
        assertTrue(RewardCatalog.Mission.clientReported("ASK_VELO").isEmpty());
        assertTrue(RewardCatalog.Mission.clientReported("CHECK_IN").isEmpty());
        assertTrue(RewardCatalog.Mission.clientReported("nope").isEmpty());
    }

    @Test
    void everyVoucherPrizeIsARealShopItem() {
        for (var s : RewardCatalog.WHEEL) {
            if (s.kind() == RewardCatalog.PrizeKind.VOUCHER) assertTrue(RewardCatalog.item(s.item()).isPresent(), s.id());
            assertTrue(s.short_().length() <= 7, "fits on the wheel: " + s.id());
        }
    }
}
