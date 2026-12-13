package io.safewave.debrief;

import io.safewave.ai.AiModels;
import io.safewave.ai.AiService;
import io.safewave.ai.AiInsightRepository;
import io.safewave.report.AiStatus;
import io.safewave.ai.DebriefData;
import io.safewave.alert.Alert;
import io.safewave.alert.AlertPriority;
import io.safewave.alert.AlertRepository;
import io.safewave.common.AuditEventRepository;
import io.safewave.common.AuditService;
import io.safewave.common.Priority;
import io.safewave.common.Text;
import io.safewave.crowd.CrowdService;
import io.safewave.feedback.Feedback;
import io.safewave.feedback.FeedbackRepository;
import io.safewave.festival.Festival;
import io.safewave.festival.FestivalService;
import io.safewave.festival.Zone;
import io.safewave.festival.ZoneDirectory;
import io.safewave.help.HelpRequest;
import io.safewave.help.HelpRequestRepository;
import io.safewave.help.HelpStatus;
import io.safewave.lostfound.LostFoundItem;
import io.safewave.lostfound.LostFoundKind;
import io.safewave.lostfound.LostFoundRepository;
import io.safewave.lostfound.LostFoundStatus;
import io.safewave.report.Report;
import io.safewave.report.ReportCategory;
import io.safewave.report.ReportRepository;
import io.safewave.report.ReportService;
import io.safewave.report.ReportStatus;
import io.safewave.safety.Closure;
import io.safewave.safety.ClosureRepository;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.team.InterventionRepository;
import io.safewave.team.TeamMemberRepository;
import io.safewave.team.TeamRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * End-of-festival debrief for the leadership team: aggregates every incident, help request, lost
 * &amp; found item, alert, closure and piece of feedback, then asks the AI engine what went well,
 * what went wrong and what to change next year. Generation runs in the background (it can take a
 * minute with Claude); the result is kept in memory per festival. Advice only: nothing is changed
 * or dispatched by it.
 */
@Service
public class DebriefService {
    private static final Logger log = LoggerFactory.getLogger(DebriefService.class);
    private static final ZoneId LOCAL = ZoneId.of("Europe/Bucharest");
    private static final Set<String> STOP = Set.of("the", "and", "with", "lost", "found", "black", "white", "blue", "red", "my", "a", "of", "in", "near",
            "small", "big", "pierdut", "gasit", "negru", "alb", "albastru", "rosu", "cu", "si", "de", "la", "un", "o");

    public enum State { NONE, GENERATING, READY, FAILED }

    public record Stats(long reports, long help, long lostFound, long feedback, long alerts, long closures, long zones, long teams) {}

    public record DebriefView(State state, AiModels.FestivalDebrief debrief, String provider, boolean fallback, Instant generatedAt,
                              Instant startedAt, String error, Stats stats, DebriefData data) {}

    private record Entry(State state, AiModels.FestivalDebrief debrief, String provider, boolean fallback, Instant generatedAt,
                         Instant startedAt, String error, DebriefData data) {}

    private final AccessService access;
    private final AiService ai;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final TransactionTemplate tx;
    private final FestivalService festivals;
    private final ZoneDirectory zones;
    private final ReportRepository reports;
    private final HelpRequestRepository help;
    private final LostFoundRepository lostFound;
    private final FeedbackRepository feedback;
    private final AlertRepository alerts;
    private final ClosureRepository closures;
    private final AuditEventRepository auditEvents;
    private final TeamRepository teams;
    private final TeamMemberRepository members;
    private final InterventionRepository interventions;
    private final AiInsightRepository insights;
    private final CrowdService crowd;
    private final Map<UUID, Entry> store = new ConcurrentHashMap<>();

    public DebriefService(AccessService access, AiService ai, RateLimiter limiter, AuditService audit, TransactionTemplate tx,
                          FestivalService festivals, ZoneDirectory zones, ReportRepository reports, HelpRequestRepository help,
                          LostFoundRepository lostFound, FeedbackRepository feedback, AlertRepository alerts, ClosureRepository closures,
                          AuditEventRepository auditEvents, TeamRepository teams, TeamMemberRepository members,
                          InterventionRepository interventions, AiInsightRepository insights, CrowdService crowd) {
        this.access = access;
        this.ai = ai;
        this.limiter = limiter;
        this.audit = audit;
        this.tx = tx;
        this.festivals = festivals;
        this.zones = zones;
        this.reports = reports;
        this.help = help;
        this.lostFound = lostFound;
        this.feedback = feedback;
        this.alerts = alerts;
        this.closures = closures;
        this.auditEvents = auditEvents;
        this.teams = teams;
        this.members = members;
        this.interventions = interventions;
        this.insights = insights;
        this.crowd = crowd;
    }

    public DebriefView get(AuthUser user, UUID festivalId) {
        access.requireFullScope(user, festivalId);
        Entry e = store.get(festivalId);
        if (e == null) return new DebriefView(State.NONE, null, null, false, null, null, null, null, null);
        return view(e);
    }

    /** Starts (or restarts) generation in the background and returns at once. */
    public DebriefView generate(AuthUser user, UUID festivalId) {
        access.requireFullScope(user, festivalId);
        Entry current = store.get(festivalId);
        if (current != null && current.state() == State.GENERATING && current.startedAt().isAfter(Instant.now().minusSeconds(240))) {
            return view(current);
        }
        // An expensive call: a few per hour per person is plenty for a review document.
        limiter.require("debrief:" + user.id(), 6, 60);
        Instant started = Instant.now();
        Entry pending = new Entry(State.GENERATING, current == null ? null : current.debrief(), current == null ? null : current.provider(),
                current != null && current.fallback(), current == null ? null : current.generatedAt(), started, null,
                current == null ? null : current.data());
        store.put(festivalId, pending);
        audit.record(user.id(), "ai.debrief", "festival", festivalId, null);
        Thread.ofVirtual().name("debrief-" + festivalId).start(() -> {
            try {
                DebriefData data = tx.execute(s -> collect(festivalId));
                AiService.Result<AiModels.FestivalDebrief> res = ai.debrief(data);
                store.put(festivalId, new Entry(State.READY, res.value(), res.provider(), res.fallback(), Instant.now(), started, null, data));
            } catch (RuntimeException ex) {
                log.error("Debrief generation failed for festival {}", festivalId, ex);
                Entry prev = store.get(festivalId);
                store.put(festivalId, new Entry(State.FAILED, prev == null ? null : prev.debrief(), prev == null ? null : prev.provider(),
                        prev != null && prev.fallback(), prev == null ? null : prev.generatedAt(), started,
                        "The review could not be generated. Try again in a minute.", prev == null ? null : prev.data()));
            }
        });
        return view(pending);
    }

    public void clear() { store.clear(); }

    private static DebriefView view(Entry e) {
        DebriefData d = e.data();
        Stats stats = d == null ? null : new Stats(d.reports().total(), d.help().total(), d.lostFound().lost() + d.lostFound().found(),
                d.feedback().responses(), d.safety().alerts(), d.safety().closures(), d.zones().size(), d.teams().size());
        return new DebriefView(e.state(), e.debrief(), e.provider(), e.fallback(), e.generatedAt(), e.startedAt(), e.error(), stats, d);
    }

    // ------------------------------------------------------------------ aggregation

    DebriefData collect(UUID festivalId) {
        Festival f = festivals.require(festivalId);
        Instant now = Instant.now();
        Instant from = f.getStartsAt() != null && f.getStartsAt().isBefore(now) ? f.getStartsAt().minus(1, ChronoUnit.DAYS) : now.minus(7, ChronoUnit.DAYS);
        List<Zone> zs = zones.zones(festivalId);
        Map<UUID, Zone> zmap = zones.map(festivalId);
        Function<UUID, String> zoneName = id -> id == null || !zmap.containsKey(id) ? "Unknown zone" : zmap.get(id).getName();

        // ---- reports
        List<Report> rs = reports.findByFestivalSince(festivalId, from);
        Function<Report, ReportCategory> cat = r -> r.getAiCategory() != null ? r.getAiCategory() : r.getCategory();
        Map<String, Long> byCat = new LinkedHashMap<>();
        for (ReportCategory c : ReportCategory.values()) byCat.put(c.name(), 0L);
        rs.forEach(r -> byCat.merge(cat.apply(r).name(), 1L, Long::sum));
        List<Report> resolved = rs.stream().filter(r -> r.getStatus() == ReportStatus.RESOLVED && r.getResolvedAt() != null).toList();
        Long avgRes = avgMinutes(resolved.stream().map(r -> Duration.between(r.getCreatedAt(), r.getResolvedAt())));
        List<DebriefData.CategoryTime> resByCat = Arrays.stream(ReportCategory.values()).map(c -> {
            List<Report> rc = resolved.stream().filter(r -> cat.apply(r) == c).toList();
            return new DebriefData.CategoryTime(c.name(), rc.size(), avgMinutes(rc.stream().map(r -> Duration.between(r.getCreatedAt(), r.getResolvedAt()))));
        }).filter(c -> c.resolved() > 0).toList();
        DebriefData.Reports rep = new DebriefData.Reports(rs.size(), resolved.size(),
                rs.stream().filter(r -> r.getStatus() == ReportStatus.DISMISSED).count(),
                rs.stream().filter(r -> r.getStatus().isActive()).count(),
                rs.stream().filter(r -> r.getDuplicateOfId() != null).count(), avgRes,
                rs.stream().filter(r -> ReportService.effective(r).ordinal() >= Priority.HIGH.ordinal()).count(),
                counts(byCat), resByCat);

        // ---- help
        List<HelpRequest> hs = help.findByFestivalSince(festivalId, from);
        List<HelpRequest> hResolved = hs.stream().filter(h -> h.getResolvedAt() != null).toList();
        long slow = hs.stream().filter(h -> h.getResolvedAt() != null
                ? Duration.between(h.getCreatedAt(), h.getResolvedAt()).toMinutes() > 10
                : h.getStatus() != HelpStatus.RESOLVED && h.getCreatedAt().isBefore(now.minus(10, ChronoUnit.MINUTES))).count();
        Map<String, Long> byKind = new LinkedHashMap<>();
        hs.forEach(h -> byKind.merge(h.getKind().label(), 1L, Long::sum));
        Map<String, Long> byTeam = new LinkedHashMap<>();
        hs.forEach(h -> byTeam.merge(h.getRequestedTeam() == null ? "INFO" : h.getRequestedTeam().name(), 1L, Long::sum));
        DebriefData.Help hp = new DebriefData.Help(hs.size(), hResolved.size(), hs.size() - hResolved.size(),
                avgMinutes(hResolved.stream().map(h -> Duration.between(h.getCreatedAt(), h.getResolvedAt()))), slow, counts(byKind), counts(byTeam));

        // ---- lost & found
        List<LostFoundItem> items = lostFound.findTop300ByFestivalIdOrderByCreatedAtDesc(festivalId);
        List<LostFoundItem> lost = items.stream().filter(i -> i.getKind() == LostFoundKind.LOST).toList();
        Map<String, Long> words = new HashMap<>();
        for (LostFoundItem i : lost) {
            for (String w : Text.cleanLine(Objects.requireNonNullElse(i.getTitle(), "")).toLowerCase(Locale.ROOT).split("[^\\p{L}]+")) {
                if (w.length() >= 3 && !STOP.contains(w)) words.merge(w, 1L, Long::sum);
            }
        }
        DebriefData.LostFound lf = new DebriefData.LostFound(lost.size(), items.size() - lost.size(),
                lost.stream().filter(i -> i.getStatus() == LostFoundStatus.MATCHED || i.getStatus() == LostFoundStatus.CLAIMED).count(),
                items.stream().filter(i -> i.getStatus() == LostFoundStatus.OPEN).count(),
                words.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed()).limit(5).map(Map.Entry::getKey).toList());

        // ---- feedback (anonymous: never who wrote what)
        List<Feedback> fbs = feedback.findByFestivalIdOrderByCreatedAtDesc(festivalId);
        List<Long> dist = new ArrayList<>(List.of(0L, 0L, 0L, 0L, 0L));
        fbs.forEach(x -> dist.set(x.getRating() - 1, dist.get(x.getRating() - 1) + 1));
        Double avgRating = fbs.isEmpty() ? null : round1(fbs.stream().mapToInt(Feedback::getRating).average().orElse(0));
        Double avgSafety = fbs.stream().map(Feedback::getSafetyRating).filter(Objects::nonNull).mapToInt(Short::intValue).average().stream()
                .mapToObj(DebriefService::round1).findFirst().orElse(null);
        DebriefData.Feedback fb = new DebriefData.Feedback(fbs.size(), avgRating, avgSafety, dist);

        // ---- alerts, closures, evacuations
        List<Alert> as = alerts.findTop100ByFestivalIdOrderByPublishedAtDesc(festivalId).stream().filter(a -> a.getPublishedAt().isAfter(from)).toList();
        List<Closure> cs = closures.findTop200ByFestivalIdOrderByCreatedAtDesc(festivalId).stream().filter(c -> c.getCreatedAt().isAfter(from)).toList();
        DebriefData.Safety safety = new DebriefData.Safety(as.size(), as.stream().filter(a -> a.getPriority() == AlertPriority.CRITICAL).count(),
                as.stream().map(Alert::getTitle).distinct().limit(15).toList(), cs.size(),
                cs.stream().map(c -> zoneName.apply(c.getZoneId()) + ": " + Text.truncate(c.getReason(), 80)).distinct().limit(10).toList(),
                auditEvents.countByActionAndEntityId("safety.evacuation_start", festivalId));

        // ---- zones (crowd peaks are from the simulated feed in this demo)
        Map<UUID, List<CrowdService.TrendPoint>> trends = crowd.trends(festivalId, latest(from, now.minus(24, ChronoUnit.HOURS)), 600);
        List<DebriefData.ZoneStat> zoneStats = new ArrayList<>();
        for (Zone z : zs) {
            List<Report> zr = rs.stream().filter(r -> z.getId().equals(r.getZoneId())).toList();
            List<CrowdService.TrendPoint> pts = trends.getOrDefault(z.getId(), List.of());
            zoneStats.add(new DebriefData.ZoneStat(z.getName(), z.getKind().name(), z.getCapacity(),
                    pts.stream().mapToInt(CrowdService.TrendPoint::densityPct).max().orElse(0),
                    (int) Math.round(pts.stream().mapToInt(CrowdService.TrendPoint::densityPct).average().orElse(0)),
                    zr.size(), zr.stream().filter(r -> cat.apply(r) == ReportCategory.MEDICAL).count(),
                    zr.stream().filter(r -> cat.apply(r) == ReportCategory.CROWDED_AREA).count(),
                    zr.stream().filter(r -> cat.apply(r) == ReportCategory.LONG_QUEUE).count(),
                    zr.stream().filter(r -> cat.apply(r) == ReportCategory.INFRASTRUCTURE).count(),
                    hs.stream().filter(h -> z.getId().equals(h.getZoneId())).count(),
                    items.stream().filter(i -> z.getId().equals(i.getZoneId())).count(),
                    cs.stream().filter(c -> z.getId().equals(c.getZoneId())).count(),
                    as.stream().filter(a -> z.getId().equals(a.getZoneId())).count()));
        }

        // ---- hours (local time)
        DateTimeFormatter hh = DateTimeFormatter.ofPattern("EEE HH:00", Locale.ENGLISH);
        TreeMap<Instant, long[]> byHour = new TreeMap<>();
        rs.forEach(r -> byHour.computeIfAbsent(r.getCreatedAt().truncatedTo(ChronoUnit.HOURS), k -> new long[2])[0]++);
        hs.forEach(h -> byHour.computeIfAbsent(h.getCreatedAt().truncatedTo(ChronoUnit.HOURS), k -> new long[2])[1]++);
        List<DebriefData.HourStat> hours = byHour.entrySet().stream()
                .map(e -> new DebriefData.HourStat(hh.format(e.getKey().atZone(LOCAL)), e.getValue()[0], e.getValue()[1])).toList();

        // ---- teams
        Map<UUID, Long> completed = new HashMap<>();
        for (Object[] row : interventions.countCompletedByTeam(festivalId, from)) completed.put((UUID) row[0], (Long) row[1]);
        Map<UUID, Long> size = members.findByFestival(festivalId).stream().collect(Collectors.groupingBy(m -> m.getTeam().getId(), Collectors.counting()));
        List<DebriefData.TeamStat> teamStats = teams.findByFestivalIdOrderByName(festivalId).stream()
                .map(t -> new DebriefData.TeamStat(t.getName(), t.getKind().name(), size.getOrDefault(t.getId(), 0L).intValue(), completed.getOrDefault(t.getId(), 0L)))
                .toList();

        DebriefData.AiUse aiUse = new DebriefData.AiUse(
                rs.stream().filter(r -> r.getAiStatus() == AiStatus.DONE || r.getAiStatus() == AiStatus.FALLBACK).count(),
                rs.stream().filter(r -> r.getAiCategory() != null && r.getAiCategory() != r.getCategory()).count(),
                insights.countByFestivalIdAndCreatedAtAfter(festivalId, from));

        // Participant free text: sanitized, truncated, never with names attached.
        List<String> samples = rs.stream().filter(r -> r.getDuplicateOfId() == null && r.getDescription() != null)
                .sorted(Comparator.comparing((Report r) -> -ReportService.effective(r).ordinal()).thenComparing(Report::getCreatedAt, Comparator.reverseOrder()))
                .limit(30).map(r -> cat.apply(r).label() + " @ " + zoneName.apply(r.getZoneId()) + ": " + Text.truncate(Text.cleanLine(r.getDescription()), 160)).toList();
        List<String> comments = fbs.stream().map(Feedback::getComment).filter(Objects::nonNull).map(c -> Text.truncate(Text.cleanLine(c), 200))
                .filter(Objects::nonNull).limit(30).toList();

        return new DebriefData(f.getName(), f.getLocationName(), f.getStartsAt(), f.getEndsAt(), now,
                f.getEndsAt() != null && f.getEndsAt().isBefore(now), rep, hp, lf, fb, zoneStats, hours, safety, teamStats, aiUse,
                samples, comments, true);
    }

    private static List<DebriefData.Count> counts(Map<String, Long> m) {
        return m.entrySet().stream().map(e -> new DebriefData.Count(e.getKey(), e.getValue()))
                .sorted(Comparator.comparingLong(DebriefData.Count::count).reversed()).toList();
    }

    private static Long avgMinutes(java.util.stream.Stream<Duration> ds) {
        OptionalDouble avg = ds.mapToLong(Duration::toSeconds).average();
        return avg.isPresent() ? Math.round(avg.getAsDouble() / 60) : null;
    }

    private static Double round1(double d) { return Math.round(d * 10) / 10.0; }

    private static Instant latest(Instant a, Instant b) { return a.isAfter(b) ? a : b; }
}
