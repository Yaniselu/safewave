package io.safewave.demo;

import io.safewave.ai.*;
import io.safewave.alert.Alert;
import io.safewave.alert.AlertPriority;
import io.safewave.alert.AlertRepository;
import io.safewave.alert.AlertSource;
import io.safewave.common.Priority;
import io.safewave.crowd.CrowdSimulator;
import io.safewave.feedback.Feedback;
import io.safewave.feedback.FeedbackRepository;
import io.safewave.festival.*;
import io.safewave.help.HelpKind;
import io.safewave.help.HelpRequest;
import io.safewave.help.HelpRequestRepository;
import io.safewave.help.HelpStatus;
import io.safewave.lostfound.LostFoundItem;
import io.safewave.lostfound.LostFoundKind;
import io.safewave.lostfound.LostFoundRepository;
import io.safewave.report.*;
import io.safewave.team.*;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Seeds the demo festival (real Costinești grounds from OpenStreetMap data) and a realistic,
 * clearly flagged history (demo_data = true). Idempotent; never runs when safewave.demo.enabled=false.
 */
@Component
public class DemoSeeder {
    private static final Logger log = LoggerFactory.getLogger(DemoSeeder.class);
    public static final String FESTIVAL_SLUG = "costinesti-summer-fest-2026";

    private final DemoProperties props;
    private final JsonMapper json;
    private final FestivalRepository festivals;
    private final ZoneRepository zones;
    private final VenueRepository venues;
    private final UserRepository users;
    private final TeamRepository teams;
    private final TeamMemberRepository members;
    private final ReportRepository reports;
    private final ReportEventRepository reportEvents;
    private final HelpRequestRepository help;
    private final InterventionRepository interventions;
    private final AlertRepository alerts;
    private final AiInsightRepository insights;
    private final LostFoundRepository lostFound;
    private final FeedbackRepository feedback;
    private final RuleBasedEngine rules;
    private final CrowdSimulator simulator;
    private final ZoneDirectory zoneDirectory;
    private final PasswordEncoder encoder;
    private final TransactionTemplate tx;
    private final JdbcTemplate jdbc;
    private final DemoExtras extras;

    public DemoSeeder(DemoProperties props, JsonMapper json, FestivalRepository festivals, ZoneRepository zones, VenueRepository venues,
                      UserRepository users, TeamRepository teams, TeamMemberRepository members, ReportRepository reports,
                      ReportEventRepository reportEvents, HelpRequestRepository help, InterventionRepository interventions,
                      AlertRepository alerts, AiInsightRepository insights, LostFoundRepository lostFound, FeedbackRepository feedback,
                      RuleBasedEngine rules, CrowdSimulator simulator, ZoneDirectory zoneDirectory, PasswordEncoder encoder,
                      TransactionTemplate tx, JdbcTemplate jdbc, DemoExtras extras) {
        this.props = props;
        this.json = json;
        this.festivals = festivals;
        this.zones = zones;
        this.venues = venues;
        this.users = users;
        this.teams = teams;
        this.members = members;
        this.reports = reports;
        this.reportEvents = reportEvents;
        this.help = help;
        this.interventions = interventions;
        this.alerts = alerts;
        this.insights = insights;
        this.lostFound = lostFound;
        this.feedback = feedback;
        this.rules = rules;
        this.simulator = simulator;
        this.zoneDirectory = zoneDirectory;
        this.encoder = encoder;
        this.tx = tx;
        this.jdbc = jdbc;
        this.extras = extras;
    }

    @EventListener(ApplicationReadyEvent.class)
    @Order(0)
    public void seed() {
        if (!props.enabled()) return;
        boolean[] relaid = {false};
        UUID[] festivalId = {null};
        tx.executeWithoutResult(s -> {
            Festival f = festivals.findBySlug(FESTIVAL_SLUG).orElseGet(this::createFestival);
            festivalId[0] = f.getId();
            // A new site plan (zones and venues) in the demo file is applied to an existing festival too.
            JsonNode layout = readLayout();
            String version = layoutVersion(layout);
            if (!version.equals(f.getLayoutVersion())) {
                applyLayout(f, layout);
                f.setLayoutVersion(version);
                relaid[0] = f.getCreatedAt().isBefore(Instant.now().minus(1, ChronoUnit.MINUTES));
            }
            f.setStatus(FestivalStatus.LIVE);
            // Keep the demo festival "live" whenever the server starts.
            if (f.getEndsAt().isBefore(Instant.now().plus(1, ChronoUnit.DAYS))) {
                f.setStartsAt(Instant.now().minus(8, ChronoUnit.HOURS));
                f.setEndsAt(Instant.now().plus(3, ChronoUnit.DAYS));
            }
            Cast cast = ensureCast(f);
            if (reports.countByFestivalId(f.getId()) == 0) seedHistory(f, cast, false);
            seedTickets(f);
            extras.seedLineup(f, cast.participant(), false);
            Integer friends = jdbc.queryForObject("SELECT count(*) FROM friendships WHERE addressee_id = ? OR requester_id = ?",
                    Integer.class, cast.participant().getId(), cast.participant().getId());
            if (friends == null || friends == 0) extras.seedSquad(f, cast.participant());
        });
        zoneDirectory.evict();
        // The scripted demo history refers to places on the plan: rebuild it on the new layout.
        if (relaid[0]) {
            log.info("Site layout changed: rebuilding the demo state on the new plan");
            reset(festivalId[0]);
        }
    }

    private JsonNode readLayout() {
        try (InputStream in = new ClassPathResource("demo/festival-costinesti.json").getInputStream()) {
            return json.readTree(in);
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Cannot read demo festival data", e);
        }
    }

    private String layoutVersion(JsonNode root) {
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                    .digest((root.get("zones").toString() + root.get("venues").toString()).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(digest);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Puts the festival's zones and venues on the plan in the demo file. Zones are matched by code and
     * updated in place (reports keep their zone); zones no longer on the plan are removed (references
     * are cleared by the schema). Venues are replaced; the line-up is rebuilt for the new stages.
     */
    private void applyLayout(Festival f, JsonNode root) {
        JsonNode fj = root.get("festival");
        f.setCenterLat(fj.get("centerLat").asDouble());
        f.setCenterLng(fj.get("centerLng").asDouble());
        f.setDefaultZoom(fj.get("defaultZoom").asDouble());
        f.setBearing(fj.get("bearing").asDouble());
        f.setEmergencyInfo(fj.get("emergencyInfo").asString());
        Map<String, UUID> zoneIds = new HashMap<>();
        Set<String> codes = new HashSet<>();
        for (JsonNode zj : root.get("zones")) {
            String code = zj.get("code").asString();
            codes.add(code);
            Zone z = zones.findByFestivalIdAndCode(f.getId(), code).orElseGet(() -> {
                Zone n = new Zone();
                n.setFestivalId(f.getId());
                n.setCode(code);
                return n;
            });
            z.setName(zj.get("name").asString());
            z.setKind(ZoneKind.valueOf(zj.get("kind").asString()));
            z.setDescription(zj.get("description").asString());
            z.setCapacity(zj.get("capacity").asInt());
            z.setPolygon(json.writeValueAsString(zj.get("polygon")));
            z.setCenterLat(zj.get("centerLat").asDouble());
            z.setCenterLng(zj.get("centerLng").asDouble());
            z.setSortOrder(zj.get("sortOrder").asInt());
            zones.save(z);
            zoneIds.put(code, z.getId());
        }
        zones.flush();
        for (Zone z : zones.findByFestivalIdOrderBySortOrder(f.getId())) {
            if (!codes.contains(z.getCode())) zones.delete(z);
        }
        venues.deleteAll(venues.findByFestivalId(f.getId()));
        venues.flush();
        for (JsonNode vj : root.get("venues")) {
            Venue v = new Venue();
            v.setFestivalId(f.getId());
            v.setZoneId(vj.hasNonNull("zone") ? zoneIds.get(vj.get("zone").asString()) : null);
            v.setKind(VenueKind.valueOf(vj.get("kind").asString()));
            v.setName(vj.get("name").asString());
            v.setDescription(vj.hasNonNull("description") ? vj.get("description").asString() : null);
            v.setLat(vj.get("lat").asDouble());
            v.setLng(vj.get("lng").asDouble());
            v.setFootprint(vj.hasNonNull("footprint") ? json.writeValueAsString(vj.get("footprint")) : null);
            v.setHeightM(vj.hasNonNull("heightM") ? vj.get("heightM").asInt() : 0);
            v.setOpenHours(vj.hasNonNull("openHours") ? vj.get("openHours").asString() : null);
            venues.save(v);
        }
        venues.flush();
        log.info("Applied site layout to '{}': {} zones, {} venues", f.getName(), zoneIds.size(), root.get("venues").size());
    }

    /** Wipes festival activity and rebuilds the scripted demo state. */
    public void reset(UUID festivalId) {
        tx.executeWithoutResult(s -> {
            Festival f = festivals.findById(festivalId).orElseThrow();
            jdbc.update("DELETE FROM reports WHERE festival_id = ?", festivalId);
            jdbc.update("DELETE FROM help_requests WHERE festival_id = ?", festivalId);
            jdbc.update("DELETE FROM alerts WHERE festival_id = ?", festivalId);
            jdbc.update("DELETE FROM ai_insights WHERE festival_id = ?", festivalId);
            jdbc.update("DELETE FROM lost_found_items WHERE festival_id = ?", festivalId);
            jdbc.update("DELETE FROM feedback WHERE festival_id = ?", festivalId);
            jdbc.update("DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@demo.safewave.app')");
            jdbc.update("DELETE FROM stored_files WHERE owner_id IN (SELECT id FROM users WHERE email LIKE '%@demo.safewave.app') AND id NOT IN (SELECT avatar_file_id FROM users WHERE avatar_file_id IS NOT NULL)");
            jdbc.update("UPDATE team_members SET status = 'AVAILABLE' WHERE team_id IN (SELECT id FROM teams WHERE festival_id = ?)", festivalId);
            jdbc.update("DELETE FROM closures WHERE festival_id = ?", festivalId);
            f.setNotice(null);
            f.setNoticeLevel(null);
            f.setEvacuationActive(false);
            Cast cast = ensureCast(f);
            seedHistory(f, cast, true);
            extras.clearSquad(cast.participant());
            extras.seedLineup(f, cast.participant(), true);
            extras.seedSquad(f, cast.participant());
        });
        zoneDirectory.evict();
    }

    /**
     * Demo ticket codes SW26-DEMO-0001 … SW26-DEMO-0200 (only their hashes are stored), so the
     * ticket check can be tried end to end. Codes ending in 01–20 are VIP passes.
     */
    private void seedTickets(Festival f) {
        Long existing = jdbc.queryForObject("SELECT count(*) FROM festival_tickets WHERE festival_id = ?", Long.class, f.getId());
        if (existing != null && existing > 0) return;
        List<Object[]> rows = new java.util.ArrayList<>();
        for (int i = 1; i <= 200; i++) {
            String code = "SW26-DEMO-%04d".formatted(i);
            rows.add(new Object[]{UUID.randomUUID(), f.getId(), io.safewave.ticket.TicketCodes.hash(f.getId(), code), i <= 20 ? "VIP · 3-day pass" : "General admission · 3-day pass"});
        }
        jdbc.batchUpdate("INSERT INTO festival_tickets (id, festival_id, code_hash, ticket_type) VALUES (?, ?, ?, ?)", rows);
    }

    // ------------------------------------------------------------------ festival & people

    private Festival createFestival() {
        try (InputStream in = new ClassPathResource("demo/festival-costinesti.json").getInputStream()) {
            JsonNode root = json.readTree(in);
            JsonNode fj = root.get("festival");
            Festival f = new Festival();
            f.setSlug(fj.get("slug").asString());
            f.setName(fj.get("name").asString());
            f.setTagline(fj.get("tagline").asString());
            f.setLocationName(fj.get("locationName").asString());
            f.setCenterLat(fj.get("centerLat").asDouble());
            f.setCenterLng(fj.get("centerLng").asDouble());
            f.setDefaultZoom(fj.get("defaultZoom").asDouble());
            f.setBearing(fj.get("bearing").asDouble());
            f.setEmergencyInfo(fj.get("emergencyInfo").asString());
            f.setStatus(FestivalStatus.LIVE);
            f.setStartsAt(Instant.now().minus(8, ChronoUnit.HOURS));
            f.setEndsAt(Instant.now().plus(3, ChronoUnit.DAYS));
            festivals.save(f);

            applyLayout(f, root);
            f.setLayoutVersion(layoutVersion(root));
            log.info("Seeded demo festival '{}'", f.getName());
            return f;
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Cannot read demo festival data", e);
        }
    }

    private record Cast(User participant, List<User> crowd, Map<String, TeamMember> staff, Map<TeamKind, Team> teams) {}

    private Cast ensureCast(Festival f) {
        String unusable = null;
        User ana = user(DemoAccounts.PARTICIPANT_EMAIL, "Ana Popescu", Role.PARTICIPANT, props.participantPassword(), f);
        User elena = user(DemoAccounts.MANAGER_EMAIL, "Elena Ionescu", Role.MANAGER, props.staffPassword(), f);
        User mihai = user(DemoAccounts.STAFF_EMAIL, "Mihai Dumitru", Role.STAFF, props.staffPassword(), f);
        String adminPassword = System.getenv("SAFEWAVE_ADMIN_PASSWORD");
        if (users.findByEmail(DemoAccounts.ADMIN_EMAIL).isEmpty()) {
            boolean generated = adminPassword == null || adminPassword.length() < 12;
            if (generated) adminPassword = randomSecret();
            user(DemoAccounts.ADMIN_EMAIL, "Festival Admin", Role.ADMIN, adminPassword, f);
            if (generated) log.warn("Generated admin password for {} (shown once, set SAFEWAVE_ADMIN_PASSWORD to choose one): {}", DemoAccounts.ADMIN_EMAIL, adminPassword);
        }
        // Supporting cast cannot log in: their hash belongs to a random secret nobody knows.
        if (users.findByEmail("andrei.security@demo.safewave.app").isEmpty()) unusable = encoder.encode(randomSecret());
        User andrei = user("andrei.security@demo.safewave.app", "Andrei Stan", Role.STAFF, unusable, f);
        User ioana = user("ioana.steward@demo.safewave.app", "Ioana Marin", Role.STAFF, unusable, f);
        User radu = user("radu.doctor@demo.safewave.app", "Dr. Radu Georgescu", Role.STAFF, unusable, f);
        User cristina = user("cristina.info@demo.safewave.app", "Cristina Pavel", Role.STAFF, unusable, f);
        User vlad = user("vlad.ops@demo.safewave.app", "Vlad Constantin", Role.STAFF, unusable, f);
        User bianca = user("bianca.security@demo.safewave.app", "Bianca Radu", Role.STAFF, unusable, f);

        String[] names = {"Alex M.", "Maria C.", "Andrei P.", "Ioana D.", "Stefan V.", "Diana R.", "Mihnea T.", "Raluca S.", "Vlad N.",
                "Bianca L.", "Tudor G.", "Ilinca F.", "Matei B.", "Sara E.", "Luca O.", "Daria H.", "Robert I.", "Carla J.", "Paul K.",
                "Irina Z.", "Sebastian U.", "Ana-Maria Q.", "Radu W.", "Teodora X.", "Mara Y."};
        List<User> crowdUsers = new ArrayList<>();
        for (int i = 0; i < names.length; i++) {
            String email = "guest%02d@demo.safewave.app".formatted(i + 1);
            crowdUsers.add(user(email, names[i], Role.PARTICIPANT, unusable, f));
        }

        Map<TeamKind, Team> t = new EnumMap<>(TeamKind.class);
        t.put(TeamKind.COMMAND, team(f, "Command Center", TeamKind.COMMAND));
        t.put(TeamKind.MEDICAL, team(f, "Medical", TeamKind.MEDICAL));
        t.put(TeamKind.SECURITY, team(f, "Security", TeamKind.SECURITY));
        t.put(TeamKind.OPERATIONS, team(f, "Crowd Operations", TeamKind.OPERATIONS));
        t.put(TeamKind.INFO, team(f, "Info & Lost and Found", TeamKind.INFO));

        Map<String, TeamMember> staff = new LinkedHashMap<>();
        staff.put("elena", member(t.get(TeamKind.COMMAND), elena, "Operations manager"));
        staff.put("mihai", member(t.get(TeamKind.MEDICAL), mihai, "Paramedic"));
        staff.put("radu", member(t.get(TeamKind.MEDICAL), radu, "Doctor on duty"));
        staff.put("andrei", member(t.get(TeamKind.SECURITY), andrei, "Security lead"));
        staff.put("bianca", member(t.get(TeamKind.SECURITY), bianca, "Security officer"));
        staff.put("ioana", member(t.get(TeamKind.OPERATIONS), ioana, "Crowd steward"));
        staff.put("vlad", member(t.get(TeamKind.OPERATIONS), vlad, "Site technician"));
        staff.put("cristina", member(t.get(TeamKind.INFO), cristina, "Info desk"));
        return new Cast(ana, crowdUsers, staff, t);
    }

    private User user(String email, String name, Role role, String passwordOrHash, Festival f) {
        return users.findByEmail(email).orElseGet(() -> {
            User u = new User();
            u.setEmail(email);
            u.setDisplayName(name);
            u.setRole(role);
            String hash = passwordOrHash == null ? encoder.encode(randomSecret())
                    : passwordOrHash.startsWith("$2") ? passwordOrHash : encoder.encode(passwordOrHash);
            u.setPasswordHash(hash);
            u.setSelectedFestivalId(f.getId());
            return users.save(u);
        });
    }

    private Team team(Festival f, String name, TeamKind kind) {
        return teams.findByFestivalIdOrderByName(f.getId()).stream().filter(t -> t.getName().equals(name)).findFirst().orElseGet(() -> {
            Team t = new Team();
            t.setFestivalId(f.getId());
            t.setName(name);
            t.setKind(kind);
            return teams.save(t);
        });
    }

    private TeamMember member(Team team, User u, String title) {
        return members.findByUserAndFestival(u.getId(), team.getFestivalId()).stream()
                .filter(m -> m.getTeam().getId().equals(team.getId())).findFirst().orElseGet(() -> {
                    TeamMember m = new TeamMember();
                    m.setTeam(team);
                    m.setUser(u);
                    m.setTitle(title);
                    return members.save(m);
                });
    }

    private static String randomSecret() {
        byte[] b = new byte[18];
        new SecureRandom().nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b) + "!a1";
    }

    // ------------------------------------------------------------------ history

    private record Script(int minutesAgo, String zone, ReportCategory category, String text, ReportStatus status, String staff, int resolveAfter) {}

    private static final List<Script> HISTORY = List.of(
            new Script(355, "SOUTH_GATE", ReportCategory.LONG_QUEUE, "Gate A line goes all the way to Henri Coandă street, only two lanes open", ReportStatus.RESOLVED, "ioana", 22),
            new Script(342, "SOUTH_GATE", ReportCategory.LONG_QUEUE, "Waiting 40 minutes at Gate A, wristband scanners slow", ReportStatus.RESOLVED, "ioana", 15),
            new Script(330, "CAMPING", ReportCategory.INFRASTRUCTURE, "Toilets near camping row C are out of water", ReportStatus.RESOLVED, "vlad", 35),
            new Script(318, "FOOD_CORNER", ReportCategory.LONG_QUEUE, "Coada uriasa la Food Corner, peste 30 de minute", ReportStatus.RESOLVED, "ioana", 28),
            new Script(301, "BEACH_CLUB", ReportCategory.LOST_ITEM, "Lost my black wallet near the beach bar", ReportStatus.RESOLVED, "cristina", 50),
            new Script(287, "MAIN_STAGE", ReportCategory.MEDICAL, "Girl feeling dizzy from the heat near the front barrier", ReportStatus.RESOLVED, "mihai", 12),
            new Script(270, "CHILL_ZONE", ReportCategory.INFRASTRUCTURE, "Broken light by the hammocks in the Chill Garden, path is dark", ReportStatus.RESOLVED, "vlad", 40),
            new Script(256, "ARENA_STAGE", ReportCategory.CROWDED_AREA, "Very packed at the Beer Garden entrance, people pushing", ReportStatus.RESOLVED, "andrei", 18),
            new Script(249, "ARENA_STAGE", ReportCategory.CROWDED_AREA, "Crowd squeezing at the left side of the Beer Garden Stage", ReportStatus.RESOLVED, "andrei", 11),
            new Script(232, "FOOD_CORNER", ReportCategory.INFRASTRUCTURE, "Water refill point next to Pizza Street is leaking", ReportStatus.RESOLVED, "vlad", 25),
            new Script(215, "NORTH_GATE", ReportCategory.OTHER, "Someone is selling fake wristbands at the bus station near Gate B", ReportStatus.RESOLVED, "bianca", 30),
            new Script(204, "MAIN_STAGE", ReportCategory.LOST_ITEM, "Am pierdut telefonul, iPhone negru cu husa transparenta, langa scena", ReportStatus.RESOLVED, "cristina", 65),
            new Script(190, "CAMPING", ReportCategory.OTHER, "Loud generator running next to the tents all night", ReportStatus.DISMISSED, null, 20),
            new Script(178, "SERVICES", ReportCategory.LONG_QUEUE, "Long wait at the Field Hospital desk, only one nurse doing check-in", ReportStatus.RESOLVED, "vlad", 33),
            new Script(166, "MAIN_STAGE", ReportCategory.CROWDED_AREA, "Front left section is packed, hard to get out", ReportStatus.RESOLVED, "ioana", 16),
            new Script(158, "BEACH_CLUB", ReportCategory.MEDICAL, "Guy cut his foot on glass at the beach", ReportStatus.RESOLVED, "radu", 14),
            new Script(140, "FOOD_CORNER", ReportCategory.CROWDED_AREA, "Food Corner is full, no room to walk between the stalls", ReportStatus.RESOLVED, "ioana", 20),
            new Script(126, "SOUTH_GATE", ReportCategory.LONG_QUEUE, "Exit lane mixed with entry lane, chaos at the gate", ReportStatus.RESOLVED, "andrei", 24),
            new Script(112, "CHILL_ZONE", ReportCategory.LOST_ITEM, "Lost blue JBL speaker in the Chill Garden", ReportStatus.RESOLVED, "cristina", 45),
            new Script(97, "ARENA_STAGE", ReportCategory.INFRASTRUCTURE, "Barrier near sound desk is loose", ReportStatus.RESOLVED, "vlad", 19),
            new Script(84, "MAIN_STAGE", ReportCategory.MEDICAL, "Someone fainted in the middle of the crowd", ReportStatus.RESOLVED, "mihai", 9),
            new Script(73, "FOOD_CORNER", ReportCategory.LONG_QUEUE, "Bar queue next to Burgers & Grill is huge", ReportStatus.RESOLVED, "ioana", 26),
            new Script(61, "CAMPING", ReportCategory.INFRASTRUCTURE, "Showers in camping zone have no hot water", ReportStatus.IN_PROGRESS, "vlad", 0),
            new Script(52, "NORTH_GATE", ReportCategory.LONG_QUEUE, "Gate B queue moving slowly, lots of people arriving from the parking", ReportStatus.RESOLVED, "andrei", 17),
            new Script(44, "BEACH_CLUB", ReportCategory.OTHER, "Music from the beach bar too loud after 2 AM", ReportStatus.OPEN, null, 0),
            new Script(38, "FOOD_CORNER", ReportCategory.INFRASTRUCTURE, "Trash bins overflowing near the Food Corner tables", ReportStatus.IN_PROGRESS, "vlad", 0),
            new Script(31, "ARENA_STAGE", ReportCategory.LOST_ITEM, "Lost a grey hoodie with keys in the pocket", ReportStatus.OPEN, null, 0),
            new Script(22, "SERVICES", ReportCategory.LONG_QUEUE, "Queue at the lockers, only one staff member", ReportStatus.OPEN, null, 0),
            new Script(15, "CHILL_ZONE", ReportCategory.INFRASTRUCTURE, "Hammock rope broken in the Chill Garden, someone could fall", ReportStatus.OPEN, null, 0));

    private void seedHistory(Festival f, Cast cast, boolean scripted) {
        Random rnd = new Random(2026);
        Instant now = Instant.now();
        Map<String, Zone> byCode = new HashMap<>();
        zones.findByFestivalIdOrderBySortOrder(f.getId()).forEach(z -> byCode.put(z.getCode(), z));
        int g = 0;
        Report lostWalletReport = null;
        for (Script s : HISTORY) {
            Zone z = byCode.get(s.zone());
            User reporter = cast.crowd().get(g++ % cast.crowd().size());
            Instant created = now.minus(s.minutesAgo(), ChronoUnit.MINUTES).minusSeconds(rnd.nextInt(50));
            Report r = report(f, z, reporter, s.category(), s.text(), created, 55 + rnd.nextInt(25));
            TeamMember m = s.staff() == null ? null : cast.staff().get(s.staff());
            if (m != null) {
                r.setAssignee(m);
                Instant assigned = created.plus(2 + rnd.nextInt(4), ChronoUnit.MINUTES);
                event(r, cast.staff().get("elena").getUser().getId(), ReportEventKind.ASSIGNED,
                        "Assigned to " + m.getUser().getDisplayName() + " (" + m.getTeam().getName() + ")", true, assigned);
                event(r, cast.staff().get("elena").getUser().getId(), ReportEventKind.STATUS_CHANGED, "A team member is on it.", false, assigned);
                Intervention i = new Intervention();
                i.setMember(m);
                i.setReportId(r.getId());
                i.setAssignedBy(cast.staff().get("elena").getUser().getId());
                i.setAssignedAt(assigned);
                if (s.status() == ReportStatus.RESOLVED) {
                    i.setStatus(InterventionStatus.COMPLETED);
                    i.setCompletedAt(created.plus(s.resolveAfter(), ChronoUnit.MINUTES));
                } else {
                    i.setStatus(InterventionStatus.ON_SITE);
                    m.setStatus(MemberStatus.BUSY);
                }
                interventions.save(i);
            }
            r.setStatus(s.status());
            if (s.status() == ReportStatus.RESOLVED || s.status() == ReportStatus.DISMISSED) {
                Instant done = created.plus(s.resolveAfter(), ChronoUnit.MINUTES);
                r.setResolvedAt(done);
                event(r, m != null ? m.getUser().getId() : cast.staff().get("elena").getUser().getId(), ReportEventKind.STATUS_CHANGED,
                        s.status() == ReportStatus.RESOLVED ? "Resolved. Thank you for helping keep the festival safe!" : "Reviewed by the team. No further action was needed.",
                        false, done);
            }
            reports.save(r);
            if (s.text().startsWith("Lost my black wallet")) lostWalletReport = r;
        }

        // Help requests: mostly handled, two still active.
        help(f, byCode.get("MAIN_STAGE"), cast.crowd().get(3), HelpKind.UNWELL, "Friend feels very sick after the sun, needs water and shade", now.minus(270, ChronoUnit.MINUTES), cast.staff().get("mihai"), true, "Hydrated and rested at the Field Hospital. Released fine.");
        help(f, byCode.get("BEACH_CLUB"), cast.crowd().get(7), HelpKind.INJURY, "Twisted ankle on the sand", now.minus(200, ChronoUnit.MINUTES), cast.staff().get("radu"), true, "Ankle strapped by the medical team.");
        help(f, byCode.get("FOOD_CORNER"), cast.crowd().get(11), HelpKind.LOST_PERSON, "Can't find my 15 year old brother, red cap", now.minus(150, ChronoUnit.MINUTES), cast.staff().get("cristina"), true, "Reunited at the Info desk.");
        help(f, byCode.get("NORTH_GATE"), cast.crowd().get(14), HelpKind.UNSAFE, "Group of people harassing us near the gate", now.minus(110, ChronoUnit.MINUTES), cast.staff().get("bianca"), true, "Security escorted the group out.");
        help(f, byCode.get("CAMPING"), cast.crowd().get(16), HelpKind.ACCESSIBILITY, "Wheelchair stuck on the sand path to camping", now.minus(75, ChronoUnit.MINUTES), cast.staff().get("vlad"), true, "Helped to the paved path.");
        help(f, byCode.get("ARENA_STAGE"), cast.crowd().get(18), HelpKind.ACCESSIBILITY, "Need help getting to the accessible viewing platform", now.minus(9, ChronoUnit.MINUTES), null, false, null);
        help(f, byCode.get("FOOD_CORNER"), cast.crowd().get(20), HelpKind.LOST_PERSON, "Lost my friend, phone is dead, meeting point?", now.minus(14, ChronoUnit.MINUTES), cast.staff().get("cristina"), false, null);

        alert(f, null, "Gates are open. Welcome!", "Gate A (town & beach) and Gate B (parking & camping) are open. Have your wristband ready and keep your ticket QR at hand.", AlertPriority.INFO, now.minus(360, ChronoUnit.MINUTES), 120, AlertSource.MANUAL, cast);
        alert(f, byCode.get("FOOD_CORNER"), "Free water refill", "Free water refill points are open at the Food Corner and next to every stage. Stay hydrated!", AlertPriority.INFO, now.minus(180, ChronoUnit.MINUTES), 120, AlertSource.MANUAL, cast);
        alert(f, null, "Heat advisory", "It's hot today. Drink water regularly, use sunscreen and take breaks in the shade at the Chill Garden. The Field Hospital by the west fence, next to the roller rink, is open 24/7.", AlertPriority.WARNING, now.minus(40, ChronoUnit.MINUTES), 240, AlertSource.MANUAL, cast);

        AiInsight past = new AiInsight();
        past.setFestivalId(f.getId());
        past.setZoneId(byCode.get("SOUTH_GATE").getId());
        past.setKind(InsightKind.ATTENTION);
        past.setSeverity(Priority.MEDIUM);
        past.setTitle("Gate A · Town & Beach: 3 similar long queue reports");
        past.setSummary("3 reports about slow entry within 15 minutes at Gate A. Wristband scanning appears to be the bottleneck.");
        past.setRecommendation("Open an extra scanning lane\nRedirect part of the arrivals to Gate B");
        past.setEvidence("{\"basedOn\":[\"3 long queue reports in 15 min\",\"density 61% (simulated sensor)\"],\"densitySource\":\"SIMULATED sensor feed\"}");
        past.setProvider("rule-based");
        past.setStatus(InsightStatus.ACKNOWLEDGED);
        past.setAcknowledgedBy(cast.staff().get("elena").getUser().getId());
        past.setCreatedAt(now.minus(338, ChronoUnit.MINUTES));
        insights.save(past);

        LostFoundItem wallet = lost(f, cast.crowd().get(4), LostFoundKind.LOST, "Black wallet", "Black leather wallet with a student card, lost near the beach bar", byCode.get("BEACH_CLUB"), now.minus(300, ChronoUnit.MINUTES));
        lost(f, cast.staff().get("cristina").getUser(), LostFoundKind.FOUND, "Black leather wallet", "Handed in at the Info desk, found on the sand by the beach bar", byCode.get("BEACH_CLUB"), now.minus(95, ChronoUnit.MINUTES));
        lost(f, cast.crowd().get(19), LostFoundKind.LOST, "Grey hoodie with keys", "Grey hoodie, keys with a red keychain in the pocket", byCode.get("ARENA_STAGE"), now.minus(31, ChronoUnit.MINUTES));
        lost(f, cast.staff().get("cristina").getUser(), LostFoundKind.FOUND, "Sunglasses", "Ray-Ban style sunglasses, black frame", byCode.get("MAIN_STAGE"), now.minus(60, ChronoUnit.MINUTES));

        int[][] ratings = {{5, 5}, {4, 5}, {5, 4}, {4, 4}, {3, 4}, {5, 5}, {4, 3}, {5, 5}, {2, 3}, {4, 4}, {5, 4}, {4, 5}};
        String[] comments = {"Felt safe the whole night, staff were quick when my friend got dizzy.", null, "Queues at Gate A were long in the afternoon.",
                "Loved the heat alert, the free water saved us.", "Food Corner gets too crowded around 21:00.", null, "Toilets in camping need more checks.",
                "The app showed which stage was less crowded, super useful!", "Waited a long time at the bar.", null, "Great vibe, clear signage.", "Lost & found desk got my phone back!"};
        for (int i = 0; i < ratings.length; i++) {
            Feedback fb = new Feedback();
            fb.setFestivalId(f.getId());
            fb.setUserId(cast.crowd().get(i).getId());
            fb.setRating((short) ratings[i][0]);
            fb.setSafetyRating((short) ratings[i][1]);
            fb.setComment(comments[i]);
            fb.setCreatedAt(now.minus(20 + i * 17L, ChronoUnit.MINUTES));
            feedback.save(fb);
        }

        if (scripted) {
            // The live demo: Main Stage is filling up (simulated sensors) and two people already
            // reported crowding. The presenter's report becomes the third and triggers attention.
            Zone main = byCode.get("MAIN_STAGE");
            simulator.surge(main.getId(), 88, Duration.ofMinutes(40));
            report(f, main, cast.crowd().get(21), ReportCategory.CROWDED_AREA, "Very crowded in front of the main stage, people pushing to get closer", now.minus(6, ChronoUnit.MINUTES), 86);
            report(f, main, cast.crowd().get(22), ReportCategory.CROWDED_AREA, "Main stage left side packed, hard to breathe and move", now.minus(3, ChronoUnit.MINUTES), 87);
        }
        // Entity listeners stamp updated_at with "now" on flush; restore realistic timestamps.
        reports.flush();
        help.flush();
        jdbc.update("UPDATE reports SET updated_at = COALESCE(resolved_at, created_at) WHERE festival_id = ? AND demo_data", f.getId());
        jdbc.update("UPDATE help_requests SET updated_at = COALESCE(resolved_at, created_at) WHERE festival_id = ? AND demo_data", f.getId());
        log.info("Seeded demo history for {} ({} reports)", f.getSlug(), reports.countByFestivalId(f.getId()));
    }

    private Report report(Festival f, Zone z, User reporter, ReportCategory category, String text, Instant created, int density) {
        Report r = new Report();
        r.setFestivalId(f.getId());
        r.setZoneId(z.getId());
        r.setReporterId(reporter.getId());
        r.setCategory(category);
        r.setDescription(text);
        r.setCreatedAt(created);
        r.setUpdatedAt(created);
        r.setDemoData(true);
        r.setPriority(switch (category) {
            case MEDICAL -> Priority.HIGH;
            case CROWDED_AREA, INFRASTRUCTURE -> Priority.MEDIUM;
            default -> Priority.LOW;
        });
        AiModels.ReportAnalysis a = rules.analyzeReport(new AiModels.ReportInput(z.getName(), z.getKind().name(), category, text, density, created), List.of());
        r.setAiCategory(a.category());
        r.setAiPriority(a.priority());
        r.setAiConfidence(BigDecimal.valueOf(a.confidence()).setScale(2, RoundingMode.HALF_UP));
        r.setAiReasoning(a.reasoning());
        r.setAiProvider(rules.name());
        r.setAiAnalyzedAt(created.plusSeconds(2));
        r.setAiStatus(AiStatus.DONE);
        reports.save(r);
        event(r, reporter.getId(), ReportEventKind.CREATED, "Report received. Our team will review it shortly.", false, created);
        event(r, null, ReportEventKind.AI_ANALYZED, "AI suggests " + a.category().label().toLowerCase() + ", " + a.priority().name().toLowerCase()
                + " priority (" + Math.round(a.confidence() * 100) + "% confidence). Suggestion only.", true, created.plusSeconds(2));
        return r;
    }

    private void event(Report r, UUID actor, ReportEventKind kind, String message, boolean internal, Instant at) {
        ReportEvent e = ReportEvent.of(r.getId(), actor, kind, message, internal);
        e.setCreatedAt(at);
        reportEvents.save(e);
    }

    private void help(Festival f, Zone z, User requester, HelpKind kind, String text, Instant created, TeamMember m, boolean resolved, String note) {
        HelpRequest h = new HelpRequest();
        h.setFestivalId(f.getId());
        h.setRequesterId(requester.getId());
        h.setZoneId(z.getId());
        h.setKind(kind);
        h.setDescription(text);
        h.setPriority(kind == HelpKind.ACCESSIBILITY ? Priority.MEDIUM : Priority.HIGH);
        h.setRequestedTeam(HelpRequest.defaultTeam(kind));
        h.setDemoData(true);
        h.setCreatedAt(created);
        h.setUpdatedAt(created);
        if (m != null) {
            h.setAssignee(m);
            h.setAssignedTeam(m.getTeam());
            h.setStatus(HelpStatus.ASSIGNED);
        }
        if (resolved) {
            h.setStatus(HelpStatus.RESOLVED);
            h.setResolvedAt(created.plus(18, ChronoUnit.MINUTES));
            h.setResolutionNote(note);
        }
        help.save(h);
        if (m != null) {
            Intervention i = new Intervention();
            i.setMember(m);
            i.setHelpRequestId(h.getId());
            i.setAssignedAt(created.plus(2, ChronoUnit.MINUTES));
            i.setStatus(resolved ? InterventionStatus.COMPLETED : InterventionStatus.EN_ROUTE);
            if (resolved) i.setCompletedAt(h.getResolvedAt());
            else m.setStatus(MemberStatus.BUSY);
            interventions.save(i);
        }
    }

    private void alert(Festival f, Zone z, String title, String message, AlertPriority p, Instant at, int minutes, AlertSource source, Cast cast) {
        Alert a = new Alert();
        a.setFestivalId(f.getId());
        a.setZoneId(z == null ? null : z.getId());
        a.setTitle(title);
        a.setMessage(message);
        a.setPriority(p);
        a.setSource(source);
        a.setCreatedBy(cast.staff().get("elena").getUser().getId());
        a.setPublishedAt(at);
        a.setCreatedAt(at);
        a.setExpiresAt(at.plus(minutes, ChronoUnit.MINUTES));
        alerts.save(a);
    }

    private LostFoundItem lost(Festival f, User reporter, LostFoundKind kind, String title, String description, Zone z, Instant at) {
        LostFoundItem i = new LostFoundItem();
        i.setFestivalId(f.getId());
        i.setReporterId(reporter.getId());
        i.setKind(kind);
        i.setTitle(title);
        i.setDescription(description);
        i.setZoneId(z.getId());
        i.setCreatedAt(at);
        return lostFound.save(i);
    }
}
