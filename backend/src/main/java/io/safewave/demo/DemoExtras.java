package io.safewave.demo;

import io.safewave.festival.Festival;
import io.safewave.festival.Venue;
import io.safewave.festival.VenueKind;
import io.safewave.festival.VenueRepository;
import io.safewave.lineup.Performance;
import io.safewave.lineup.PerformanceRepository;
import io.safewave.lineup.PerformanceStatus;
import io.safewave.squad.SquadService;
import io.safewave.user.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Demo-only data for the line-up and Squad. Everything here is fictional and labelled as such in
 * the apps: the artists are invented, and the demo friends' positions are simulated walks along
 * the real walkway network (marked {@code simulated} so the map shows them as such).
 */
@Component
public class DemoExtras {
    private static final Logger log = LoggerFactory.getLogger(DemoExtras.class);

    /** Ana's demo friends (supporting cast accounts that cannot sign in). */
    static final List<String> FRIEND_EMAILS = List.of("guest02@demo.safewave.app", "guest11@demo.safewave.app", "guest12@demo.safewave.app");
    static final String REQUEST_EMAIL = "guest05@demo.safewave.app";

    private record StagePlan(String venueName, int setMinutes, int changeover, String genre, List<String> artists) {}

    private static final List<StagePlan> PLANS = List.of(
            new StagePlan("Main Stage", 70, 25, "Pop / Rock", List.of("Golden Dunes", "The Saltwater Kids", "Velvet Harbor", "Luna Vega & The Waves",
                    "Sunset Atlas", "Electric Pelicans", "Neon Tide", "Black Sea Orchestra")),
            new StagePlan("Beer Garden Stage", 60, 15, "Live & party", List.of("Tidal Pulse", "Kora Nox", "DJ Coral", "Hexa Bloom", "Night Ferry",
                    "Static Lagoon", "Mira Sol b2b Deep Current", "Aurora Drift", "Low Tide Club")),
            new StagePlan("Central Stage", 50, 20, "Indie", List.of("Paper Lanterns", "Seaglass", "Blue Kite", "The Late Bloomers", "Cobalt Youth",
                    "Lighthouse Club", "Saltpaper", "Ana & The Fireflies")),
            new StagePlan("Stand-up Comedy Tent", 40, 20, "Comedy", List.of("Open Mic Hour", "Improv Crew Costinești", "Stand-up: Matei Vesel",
                    "Stand-up: Clara Zâmbet", "Roast Battle", "Late Night Laughs")));

    private final PerformanceRepository performances;
    private final VenueRepository venues;
    private final JdbcTemplate jdbc;
    private final SquadService squad;
    private final DemoProperties props;
    private final JsonMapper json;

    private double[][] nodes = new double[0][];
    private List<List<Integer>> adjacency = List.of();
    private final Map<UUID, Walker> walkers = new ConcurrentHashMap<>();
    private final Random random = new Random(7);

    /** A simulated friend walking from one walkway node to the next. */
    private static final class Walker {
        int from, to, prev = -1;
        double progress;
        double speed;
        int pauseTicks;
    }

    public DemoExtras(PerformanceRepository performances, VenueRepository venues, JdbcTemplate jdbc, SquadService squad,
                      DemoProperties props, JsonMapper json) {
        this.performances = performances;
        this.venues = venues;
        this.jdbc = jdbc;
        this.squad = squad;
        this.props = props;
        this.json = json;
        loadWalkways();
    }

    /** Builds a line-up around the current time, so there is always something live during a demo. */
    void seedLineup(Festival f, User fan, boolean force) {
        List<Performance> existing = performances.findByFestivalIdOrderByStartsAt(f.getId());
        Instant now = Instant.now();
        boolean stale = existing.isEmpty() || existing.getLast().getEndsAt().isBefore(now.plus(3, ChronoUnit.HOURS))
                || existing.getFirst().getStartsAt().isAfter(now);
        if (!force && !stale) return;
        jdbc.update("DELETE FROM performances WHERE festival_id = ?", f.getId());

        Map<String, Venue> stages = new HashMap<>();
        for (Venue v : venues.findByFestivalId(f.getId())) if (v.getKind() == VenueKind.STAGE) stages.put(v.getName(), v);
        Instant start0 = now.truncatedTo(ChronoUnit.HOURS).minus(3, ChronoUnit.HOURS);
        Instant until = now.plus(14, ChronoUnit.HOURS);
        List<Performance> all = new ArrayList<>();
        int stageIndex = 0;
        for (StagePlan plan : PLANS) {
            Venue stage = stages.get(plan.venueName());
            if (stage == null) continue;
            Instant t = start0.plus(stageIndex * 10L, ChronoUnit.MINUTES);
            int i = 0;
            while (t.isBefore(until)) {
                Performance p = new Performance();
                p.setFestivalId(f.getId());
                p.setStageVenueId(stage.getId());
                p.setArtist(plan.artists().get(i % plan.artists().size()));
                p.setGenre(plan.genre());
                p.setDescription("Fictional demo artist.");
                // Later sets on the main stage run longer (headliners).
                int minutes = plan.setMinutes() + (plan.venueName().equals("Main Stage") && t.isAfter(now.plus(4, ChronoUnit.HOURS)) ? 20 : 0);
                p.setStartsAt(t);
                p.setOriginalStartsAt(t);
                p.setEndsAt(t.plus(minutes, ChronoUnit.MINUTES));
                p.setStatus(PerformanceStatus.SCHEDULED);
                all.add(p);
                t = p.getEndsAt().plus(plan.changeover(), ChronoUnit.MINUTES);
                i++;
            }
            stageIndex++;
        }
        // A realistic day: the next main-stage set runs late and one indie set was cancelled.
        Performance delayed = next(all, stages.get("Main Stage"), now, 1);
        if (delayed != null) {
            for (Performance p : all) {
                if (p.getStageVenueId().equals(delayed.getStageVenueId()) && !p.getStartsAt().isBefore(delayed.getStartsAt())) {
                    p.setStartsAt(p.getStartsAt().plus(20, ChronoUnit.MINUTES));
                    p.setEndsAt(p.getEndsAt().plus(20, ChronoUnit.MINUTES));
                    p.setStatus(PerformanceStatus.DELAYED);
                }
            }
            delayed.setNote("Soundcheck is running late.");
        }
        Performance cancelled = next(all, stages.get("Central Stage"), now, 2);
        if (cancelled != null) {
            cancelled.setStatus(PerformanceStatus.CANCELLED);
            cancelled.setNote("Flight cancelled. Sorry!");
        }
        performances.saveAllAndFlush(all);
        if (fan != null) {
            for (Performance p : List.of(Objects.requireNonNullElse(next(all, stages.get("Main Stage"), now, 0), all.getFirst()),
                    Objects.requireNonNullElse(delayed, all.getFirst()))) {
                jdbc.update("INSERT INTO performance_favorites (user_id, performance_id) VALUES (?, ?) ON CONFLICT DO NOTHING", fan.getId(), p.getId());
            }
        }
        log.info("Seeded demo line-up: {} sets (fictional artists)", all.size());
    }

    private static Performance next(List<Performance> all, Venue stage, Instant now, int skip) {
        if (stage == null) return null;
        return all.stream().filter(p -> p.getStageVenueId().equals(stage.getId()) && p.getStartsAt().isAfter(now))
                .sorted(Comparator.comparing(Performance::getStartsAt)).skip(skip).findFirst().orElse(null);
    }

    /** Ana's squad: three friends sharing (simulated) locations and one pending request. */
    void seedSquad(Festival f, User ana) {
        List<UUID> friendIds = new ArrayList<>();
        for (String email : FRIEND_EMAILS) {
            UUID id = userId(email);
            if (id == null) continue;
            friendIds.add(id);
            jdbc.update("""
                    INSERT INTO friendships (id, requester_id, addressee_id, status, accepted_at) VALUES (?, ?, ?, 'ACCEPTED', now())
                    ON CONFLICT (requester_id, addressee_id) DO NOTHING""", UUID.randomUUID(), id, ana.getId());
            jdbc.update("""
                    INSERT INTO location_shares (user_id, festival_id, sharing_until, simulated) VALUES (?, ?, ?, true)
                    ON CONFLICT (user_id) DO UPDATE SET sharing_until = EXCLUDED.sharing_until, simulated = true""",
                    id, f.getId(), Timestamp.from(Instant.now().plus(Duration.ofHours(12))));
        }
        UUID requester = userId(REQUEST_EMAIL);
        if (requester != null) {
            jdbc.update("""
                    INSERT INTO friendships (id, requester_id, addressee_id, status) VALUES (?, ?, ?, 'PENDING')
                    ON CONFLICT (requester_id, addressee_id) DO NOTHING""", UUID.randomUUID(), requester, ana.getId());
        }
        walkers.clear();
        for (UUID id : friendIds) placeWalker(id);
    }

    /** Removes demo squad state (used by the demo reset). */
    void clearSquad(User ana) {
        jdbc.update("DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?", ana.getId(), ana.getId());
        jdbc.update("DELETE FROM location_shares WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@demo.safewave.app')");
        jdbc.update("DELETE FROM meetups WHERE created_by IN (SELECT id FROM users WHERE email LIKE '%@demo.safewave.app')");
        walkers.clear();
    }

    /** Moves each simulated friend a few metres along the walkways (about walking pace). */
    @Scheduled(fixedDelay = 3_000, initialDelay = 20_000)
    public void walk() {
        if (!props.enabled() || nodes.length == 0) return;
        List<Map<String, Object>> sharing = jdbc.queryForList("""
                SELECT s.user_id, u.display_name FROM location_shares s JOIN users u ON u.id = s.user_id
                WHERE s.simulated AND s.sharing_until > now() AND u.email LIKE 'guest%@demo.safewave.app'""");
        for (Map<String, Object> row : sharing) {
            UUID id = (UUID) row.get("user_id");
            Walker w = walkers.computeIfAbsent(id, k -> newWalker());
            if (w.pauseTicks > 0) {
                w.pauseTicks--;
            } else {
                double length = metres(nodes[w.from], nodes[w.to]);
                w.progress += w.speed * 3;
                while (w.progress >= length) {
                    w.progress -= length;
                    int next = pickNext(w.to, w.from);
                    w.prev = w.from;
                    w.from = w.to;
                    w.to = next;
                    length = metres(nodes[w.from], nodes[w.to]);
                    // Now and then a friend stops for a while (a set, a drink, a queue).
                    if (random.nextDouble() < 0.12) { w.pauseTicks = 5 + random.nextInt(25); break; }
                }
            }
            double t = Math.min(1, w.progress / Math.max(0.1, metres(nodes[w.from], nodes[w.to])));
            double lng = nodes[w.from][0] + (nodes[w.to][0] - nodes[w.from][0]) * t;
            double lat = nodes[w.from][1] + (nodes[w.to][1] - nodes[w.from][1]) * t;
            float heading = (float) bearing(nodes[w.from], nodes[w.to]);
            squad.store(id, (String) row.get("display_name"), lat, lng, 4f + random.nextInt(4), heading, true);
        }
    }

    private void placeWalker(UUID id) {
        walkers.put(id, newWalker());
    }

    private Walker newWalker() {
        Walker w = new Walker();
        w.from = random.nextInt(nodes.length);
        w.to = pickNext(w.from, -1);
        w.speed = 0.9 + random.nextDouble() * 0.5;
        return w;
    }

    private int pickNext(int at, int avoid) {
        List<Integer> options = adjacency.get(at);
        if (options.isEmpty()) return at;
        if (options.size() == 1) return options.getFirst();
        int pick;
        do { pick = options.get(random.nextInt(options.size())); } while (pick == avoid);
        return pick;
    }

    private void loadWalkways() {
        try (InputStream in = new ClassPathResource("demo/costinesti-walkways.json").getInputStream()) {
            JsonNode root = json.readTree(in);
            JsonNode ns = root.get("nodes");
            nodes = new double[ns.size()][];
            List<List<Integer>> adj = new ArrayList<>();
            for (int i = 0; i < ns.size(); i++) {
                nodes[i] = new double[]{ns.get(i).get(0).asDouble(), ns.get(i).get(1).asDouble()};
                adj.add(new ArrayList<>());
            }
            for (JsonNode e : root.get("edges")) {
                int a = e.get(0).asInt(), b = e.get(1).asInt();
                adj.get(a).add(b);
                adj.get(b).add(a);
            }
            adjacency = adj;
        } catch (IOException | RuntimeException e) {
            log.warn("Demo walkways not available, simulated friends stay put: {}", e.getMessage());
        }
    }

    private UUID userId(String email) {
        List<UUID> ids = jdbc.queryForList("SELECT id FROM users WHERE email = ?", UUID.class, email);
        return ids.isEmpty() ? null : ids.getFirst();
    }

    private static double metres(double[] a, double[] b) {
        double x = Math.toRadians(b[0] - a[0]) * Math.cos(Math.toRadians((a[1] + b[1]) / 2));
        double y = Math.toRadians(b[1] - a[1]);
        return Math.sqrt(x * x + y * y) * 6_371_000;
    }

    private static double bearing(double[] a, double[] b) {
        double x = Math.toRadians(b[0] - a[0]) * Math.cos(Math.toRadians((a[1] + b[1]) / 2));
        double y = Math.toRadians(b[1] - a[1]);
        return (Math.toDegrees(Math.atan2(x, y)) + 360) % 360;
    }
}
