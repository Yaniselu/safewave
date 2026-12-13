package io.safewave.ai;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Priority;
import io.safewave.common.Text;
import io.safewave.crowd.CrowdForecastService;
import io.safewave.crowd.CrowdService;
import io.safewave.festival.*;
import io.safewave.help.HelpRequest;
import io.safewave.help.HelpRequestRepository;
import io.safewave.help.HelpStatus;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.report.*;
import io.safewave.security.AccessService;
import io.safewave.security.OpsScope;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * Orchestrates AI analysis. Every output is advisory: it is stored with its evidence, shown to
 * organizers and never changes a status or dispatches anyone by itself. AI may raise the
 * attention level of a report (effective priority = max of human and AI priority) but never
 * lower what the participant or an organizer set.
 */
@Service
public class AiService {
    private static final Logger log = LoggerFactory.getLogger(AiService.class);
    private static final List<ReportStatus> ACTIVE = List.of(ReportStatus.OPEN, ReportStatus.IN_PROGRESS);

    private final AiProperties props;
    private final ClaudeEngine claude;
    private final RuleBasedEngine rules;
    private final ReportRepository reports;
    private final ReportEventRepository reportEvents;
    private final ReportService reportService;
    private final HelpRequestRepository help;
    private final AiInsightRepository insights;
    private final ZoneDirectory zones;
    private final FestivalRepository festivalRepo;
    private final CrowdService crowd;
    private final CrowdForecastService forecasts;
    private final RealtimePublisher realtime;
    private final AccessService access;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final TransactionTemplate tx;
    private final JsonMapper json;
    private final Map<UUID, Object> zoneLocks = new ConcurrentHashMap<>();
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();

    private record CacheEntry(Object value, Instant at) {}

    public AiService(AiProperties props, ClaudeEngine claude, RuleBasedEngine rules, ReportRepository reports,
                     ReportEventRepository reportEvents, ReportService reportService, HelpRequestRepository help,
                     AiInsightRepository insights, ZoneDirectory zones, FestivalRepository festivalRepo, CrowdService crowd,
                     CrowdForecastService forecasts, RealtimePublisher realtime, AccessService access, RateLimiter limiter,
                     AuditService audit, TransactionTemplate tx, JsonMapper json) {
        this.props = props;
        this.claude = claude;
        this.rules = rules;
        this.reports = reports;
        this.reportEvents = reportEvents;
        this.reportService = reportService;
        this.help = help;
        this.insights = insights;
        this.zones = zones;
        this.festivalRepo = festivalRepo;
        this.crowd = crowd;
        this.forecasts = forecasts;
        this.realtime = realtime;
        this.access = access;
        this.limiter = limiter;
        this.audit = audit;
        this.tx = tx;
        this.json = json;
    }

    // ------------------------------------------------------------------ engine selection

    public record Result<T>(T value, String provider, boolean fallback) {}

    <T> Result<T> run(Function<AiEngine, T> call) {
        if (props.enabled() && claude.available()) {
            try {
                return new Result<>(call.apply(claude), claude.name(), false);
            } catch (RuntimeException e) {
                log.warn("Claude call failed ({}); using the rule-based engine", e.getClass().getSimpleName());
                return new Result<>(call.apply(rules), rules.name() + " (fallback)", true);
            }
        }
        return new Result<>(call.apply(rules), rules.name(), false);
    }

    public AiDtos.Status status() {
        boolean on = props.enabled() && claude.available();
        return new AiDtos.Status(on ? claude.name() : rules.name(), claude.available(), on ? props.model() : null, on);
    }

    // ------------------------------------------------------------------ report pipeline

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onReportCreated(ReportCreatedEvent event) {
        try {
            analyze(event.reportId());
        } catch (RuntimeException e) {
            log.error("AI analysis failed for report {}", event.reportId(), e);
            tx.executeWithoutResult(s -> reports.findById(event.reportId()).ifPresent(r -> r.setAiStatus(AiStatus.FAILED)));
        }
    }

    private record Prepared(UUID festivalId, UUID zoneId, AiModels.ReportInput input, List<AiModels.Candidate> candidates,
                            Map<String, Report> refs, Priority fallbackPriority) {}

    public void analyze(UUID reportId) {
        Prepared p = tx.execute(s -> prepare(reportId));
        if (p == null) return;
        Result<AiModels.ReportAnalysis> res = run(e -> e.analyzeReport(p.input(), p.candidates()));
        AiModels.ReportAnalysis a = res.value();

        tx.executeWithoutResult(s -> {
            Report r = reports.findDetailed(reportId).orElse(null);
            if (r == null) return;
            ReportCategory category = a.category() != null ? a.category() : r.getCategory();
            Priority priority = a.priority() != null ? a.priority() : p.fallbackPriority();
            double confidence = Double.isFinite(a.confidence()) ? Math.clamp(a.confidence(), 0, 1) : 0.5;
            Report dup = a.duplicateOf() == null ? null : p.refs().get(a.duplicateOf().trim().toUpperCase(Locale.ROOT));
            String reasoning = Text.truncate(Text.cleanLine(a.reasoning()), 400);

            r.setAiCategory(category);
            r.setAiPriority(priority);
            r.setAiConfidence(BigDecimal.valueOf(confidence).setScale(2, RoundingMode.HALF_UP));
            r.setAiReasoning(reasoning);
            r.setAiProvider(res.provider());
            r.setAiAnalyzedAt(Instant.now());
            r.setAiStatus(res.fallback() ? AiStatus.FALLBACK : AiStatus.DONE);
            if (dup != null) r.setDuplicateOfId(dup.getDuplicateOfId() != null ? dup.getDuplicateOfId() : dup.getId());

            StringBuilder msg = new StringBuilder("AI suggests ").append(category.label().toLowerCase())
                    .append(", ").append(priority.name().toLowerCase()).append(" priority (")
                    .append(Math.round(confidence * 100)).append("% confidence)");
            if (dup != null) msg.append("; likely the same issue as an earlier report");
            msg.append(". Suggestion only.");
            reportEvents.save(ReportEvent.of(r.getId(), null, ReportEventKind.AI_ANALYZED, msg.toString(), true));
            realtime.toOps(r.getFestivalId(), "report.updated", reportService.toOpsList(List.of(r)).getFirst(), ReportService.audience(r));
        });
        checkAttention(p.festivalId(), p.zoneId());
    }

    private Prepared prepare(UUID reportId) {
        Report r = reports.findById(reportId).orElse(null);
        if (r == null) return null;
        Optional<Zone> zone = zones.find(r.getFestivalId(), r.getZoneId());
        int density = zone.map(z -> densityOf(r.getFestivalId(), z.getId())).orElse(0);
        AiModels.ReportInput input = new AiModels.ReportInput(zone.map(Zone::getName).orElse("Unknown zone"),
                zone.map(z -> z.getKind().name()).orElse("UNKNOWN"), r.getCategory(), r.getDescription(), density, r.getCreatedAt());

        Instant since = Instant.now().minus(props.duplicateWindow());
        List<Report> recent = reports.findRecentActive(r.getFestivalId(), r.getId(), since, ACTIVE).stream()
                .filter(c -> c.getCreatedAt().isBefore(r.getCreatedAt()) || c.getCreatedAt().equals(r.getCreatedAt()))
                .sorted(Comparator.comparing((Report c) -> !Objects.equals(c.getZoneId(), r.getZoneId())).thenComparing(Report::getCreatedAt, Comparator.reverseOrder()))
                .limit(12).toList();
        Map<String, Report> refs = new LinkedHashMap<>();
        List<AiModels.Candidate> candidates = new ArrayList<>();
        int i = 1;
        for (Report c : recent) {
            String ref = "C" + i++;
            refs.put(ref, c);
            candidates.add(new AiModels.Candidate(ref, zones.name(c.getFestivalId(), c.getZoneId()),
                    c.getAiCategory() != null ? c.getAiCategory() : c.getCategory(), Text.truncate(c.getDescription(), 300),
                    Duration.between(c.getCreatedAt(), r.getCreatedAt()).toMinutes()));
        }
        return new Prepared(r.getFestivalId(), r.getZoneId(), input, candidates, refs, r.getPriority());
    }

    /** Creates or refreshes an ATTENTION insight when similar reports cluster in a zone. */
    public void checkAttention(UUID festivalId, UUID zoneId) {
        if (zoneId == null) return;
        synchronized (zoneLocks.computeIfAbsent(zoneId, k -> new Object())) {
            AiModels.ZoneContext ctx = tx.execute(s -> {
                Instant since = Instant.now().minus(props.attentionWindow());
                List<Report> recent = reports.findByZoneSince(festivalId, zoneId, since).stream().filter(r -> r.getStatus().isActive()).toList();
                Map<ReportCategory, Long> byCat = recent.stream().collect(Collectors.groupingBy(
                        r -> r.getAiCategory() != null ? r.getAiCategory() : r.getCategory(), Collectors.counting()));
                long top = byCat.values().stream().max(Long::compare).orElse(0L);
                boolean critical = recent.stream().anyMatch(r -> ReportService.effective(r) == Priority.CRITICAL);
                int density = densityOf(festivalId, zoneId);
                boolean trigger = top >= props.attentionThreshold() || (density >= 85 && top >= 2) || critical;
                return trigger ? zoneContext(festivalId, zoneId) : null;
            });
            if (ctx == null) return;
            Result<AiModels.ZoneAssessment> res = run(e -> e.assessZone(ctx));
            AiModels.ZoneAssessment a = res.value();
            tx.executeWithoutResult(s -> {
                Optional<AiInsight> existing = insights.findLatestOpen(festivalId, zoneId, InsightKind.ATTENTION, Instant.now().minus(30, ChronoUnit.MINUTES));
                AiInsight insight = existing.orElseGet(AiInsight::new);
                insight.setFestivalId(festivalId);
                insight.setZoneId(zoneId);
                insight.setKind(InsightKind.ATTENTION);
                fill(insight, a.severity(), a.title(), a.summary(), a.recommendations(), evidence(ctx, a.basedOn()), res.provider());
                insights.save(insight);
                realtime.toOps(festivalId, existing.isPresent() ? "insight.updated" : "insight.created", view(insight), OpsScope.INSIGHT_TEAMS);
            });
        }
    }

    // ------------------------------------------------------------------ crowd risk

    @Scheduled(initialDelay = 45_000, fixedDelay = 30_000)
    void crowdRiskScan() {
        for (Festival f : festivalRepo.findByStatus(FestivalStatus.LIVE)) {
            try {
                scanFestival(f.getId());
            } catch (RuntimeException e) {
                log.warn("Crowd risk scan failed for festival {}", f.getId(), e);
            }
        }
    }

    void scanFestival(UUID festivalId) {
        Map<UUID, Integer> active = activeByZone(festivalId);
        for (CrowdForecastService.ZoneForecast fc : forecasts.forecast(festivalId, active)) {
            if (fc.projectedPct() < 90 || fc.densityPct() < 75 || fc.slopePerMin() <= 0.2) continue;
            tx.executeWithoutResult(s -> {
                if (insights.findLatestOpen(festivalId, fc.zoneId(), InsightKind.CROWD_RISK, Instant.now().minus(20, ChronoUnit.MINUTES)).isPresent()) return;
                AiInsight i = new AiInsight();
                i.setFestivalId(festivalId);
                i.setZoneId(fc.zoneId());
                i.setKind(InsightKind.CROWD_RISK);
                fill(i, fc.projectedPct() >= 97 ? Priority.CRITICAL : Priority.HIGH,
                        "%s projected to reach %d%% in %d min".formatted(fc.zoneName(), fc.projectedPct(), CrowdForecastService.HORIZON_MIN),
                        "Estimated density is %d%% and rising about %.1f points per minute. If the trend continues the zone will be close to capacity."
                                .formatted(fc.densityPct(), fc.slopePerMin()),
                        List.of("Check crowd flow at the zone entrances", "Consider holding or redirecting arrivals to a quieter area",
                                "Prepare a participant alert in case the trend continues"),
                        json.writeValueAsString(Map.of("densityPct", fc.densityPct(), "projectedPct", fc.projectedPct(),
                                "slopePerMin", fc.slopePerMin(), "samples", fc.samples(), "method", CrowdForecastService.METHOD,
                                "source", "SIMULATED sensor feed")),
                        "forecast-model");
                insights.save(i);
                realtime.toOps(festivalId, "insight.created", view(i), OpsScope.INSIGHT_TEAMS);
            });
        }
    }

    // ------------------------------------------------------------------ organizer endpoints

    public List<AiDtos.InsightView> listInsights(AuthUser user, UUID festivalId, boolean includeClosed) {
        // Crowd-risk insights go to management, Security and Crowd Operations; others get an empty list.
        if (!access.scope(user, festivalId).insights()) return List.of();
        List<InsightStatus> statuses = includeClosed ? List.of(InsightStatus.values()) : List.of(InsightStatus.OPEN, InsightStatus.ACKNOWLEDGED);
        return tx.execute(s -> insights.findTop50ByFestivalIdAndStatusInOrderByCreatedAtDesc(festivalId, statuses).stream().map(this::view).toList());
    }

    public AiDtos.InsightView setInsightStatus(AuthUser user, UUID id, InsightStatus status) {
        return tx.execute(s -> {
            AiInsight i = insights.findById(id).orElseThrow(() -> ApiException.notFound("Insight"));
            OpsScope scope = access.scopeOrNull(user, i.getFestivalId());
            if (scope == null || !scope.insights()) throw ApiException.notFound("Insight");
            i.setStatus(status);
            i.setAcknowledgedBy(user.id());
            audit.record(user.id(), "insight." + status.name().toLowerCase(), "ai_insight", id, null);
            AiDtos.InsightView v = view(i);
            realtime.toOps(i.getFestivalId(), "insight.updated", v, OpsScope.INSIGHT_TEAMS);
            return v;
        });
    }

    public AiDtos.Generated<AiModels.ZoneAssessment> zoneSummary(AuthUser user, UUID festivalId, UUID zoneId) {
        access.requireFullScope(user, festivalId);
        zones.find(festivalId, zoneId).orElseThrow(() -> ApiException.notFound("Zone"));
        return cached("zone:" + zoneId, 20, () -> {
            limiter.require("ai:" + user.id(), 20, 20);
            AiModels.ZoneContext ctx = tx.execute(s -> zoneContext(festivalId, zoneId));
            return generated(run(e -> e.assessZone(ctx)));
        });
    }

    public AiDtos.Generated<AiModels.AssistantAnswer> ask(AuthUser user, UUID festivalId, String question) {
        access.requireFullScope(user, festivalId);
        String q = Text.cleanLine(question);
        if (q == null) throw ApiException.badRequest("Ask a question");
        limiter.require("ai:" + user.id(), 20, 20);
        OpsSnapshot snapshot = tx.execute(s -> snapshot(festivalId));
        audit.record(user.id(), "ai.assistant", "festival", festivalId, Text.truncate(q, 200));
        return generated(run(e -> e.answer(Text.truncate(q, 300), snapshot)));
    }

    public AiDtos.Generated<AiModels.AlertDraft> draftAlert(AuthUser user, UUID festivalId, UUID zoneId) {
        access.requireManager(user, festivalId);
        zones.find(festivalId, zoneId).orElseThrow(() -> ApiException.notFound("Zone"));
        limiter.require("ai:" + user.id(), 20, 20);
        AiModels.ZoneContext ctx = tx.execute(s -> zoneContext(festivalId, zoneId));
        Result<AiModels.AlertDraft> res = run(e -> e.draftAlert(ctx));
        AiModels.AlertDraft d = res.value();
        AiModels.AlertDraft safe = new AiModels.AlertDraft(Text.truncate(Text.cleanLine(d.title()), 60),
                Text.truncate(Text.clean(d.message()), 280), d.priority() == null ? io.safewave.alert.AlertPriority.INFO : d.priority());
        return new AiDtos.Generated<>(safe, res.provider(), res.fallback(), Instant.now());
    }

    public AiDtos.Generated<AiModels.FestivalBriefing> briefing(AuthUser user, UUID festivalId) {
        access.requireFullScope(user, festivalId);
        return cached("briefing:" + festivalId, 30, () -> {
            limiter.require("ai:" + user.id(), 20, 20);
            OpsSnapshot snapshot = tx.execute(s -> snapshot(festivalId));
            return generated(run(e -> e.briefing(snapshot)));
        });
    }

    /** End-of-festival review (the caller checks access and runs it off the request thread). */
    public Result<AiModels.FestivalDebrief> debrief(DebriefData data) {
        return run(e -> e.debrief(data));
    }

    public List<CrowdForecastService.ZoneForecast> forecast(AuthUser user, UUID festivalId) {
        access.requireOpsAccess(user, festivalId);   // crowd estimates only: useful to every team
        return forecasts.forecast(festivalId, tx.execute(s -> activeByZone(festivalId)));
    }

    // ------------------------------------------------------------------ context builders

    AiModels.ZoneContext zoneContext(UUID festivalId, UUID zoneId) {
        Zone z = zones.find(festivalId, zoneId).orElseThrow(() -> ApiException.notFound("Zone"));
        CrowdService.ZoneCrowd c = crowd.current(List.of(z)).getFirst();
        Instant since = Instant.now().minus(30, ChronoUnit.MINUTES);
        List<Report> recent = reports.findByZoneSince(festivalId, zoneId, since);
        List<AiModels.ZoneReport> zr = new ArrayList<>();
        int i = 1;
        for (Report r : recent.stream().limit(15).toList()) {
            zr.add(new AiModels.ZoneReport("R" + i++, r.getAiCategory() != null ? r.getAiCategory() : r.getCategory(),
                    ReportService.effective(r), r.getStatus().name(), Text.truncate(r.getDescription(), 200),
                    Duration.between(r.getCreatedAt(), Instant.now()).toMinutes()));
        }
        int openHelp = (int) help.findForFestival(festivalId, List.of(HelpStatus.RECEIVED, HelpStatus.ASSIGNED)).stream()
                .filter(h -> zoneId.equals(h.getZoneId())).count();
        return new AiModels.ZoneContext(z.getName(), z.getKind().name(), c.densityPct(), c.trend(), z.getCapacity(), zr, openHelp);
    }

    OpsSnapshot snapshot(UUID festivalId) {
        Festival f = festivalRepo.findById(festivalId).orElseThrow(() -> ApiException.notFound("Festival"));
        Map<UUID, Integer> active = activeByZone(festivalId);
        Map<UUID, Long> helpByZone = help.findForFestival(festivalId, List.of(HelpStatus.RECEIVED, HelpStatus.ASSIGNED)).stream()
                .filter(h -> h.getZoneId() != null).collect(Collectors.groupingBy(HelpRequest::getZoneId, Collectors.counting()));
        Set<UUID> flagged = insights.findTop50ByFestivalIdAndStatusInOrderByCreatedAtDesc(festivalId, List.of(InsightStatus.OPEN)).stream()
                .map(AiInsight::getZoneId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<UUID, Zone> zmap = zones.map(festivalId);
        List<OpsSnapshot.ZoneState> states = crowd.current(new ArrayList<>(zmap.values())).stream().map(c -> {
            Zone z = zmap.get(c.zoneId());
            return new OpsSnapshot.ZoneState(z.getName(), z.getKind().name(), c.densityPct(), c.level().name(), c.trend(),
                    active.getOrDefault(z.getId(), 0), helpByZone.getOrDefault(z.getId(), 0L).intValue(), flagged.contains(z.getId()));
        }).toList();

        Double avg = reports.averageResolutionSeconds(festivalId);
        OpsSnapshot.Counts counts = new OpsSnapshot.Counts(reports.countByFestivalId(festivalId),
                reports.countByFestivalIdAndStatusIn(festivalId, List.of(ReportStatus.OPEN)),
                reports.countByFestivalIdAndStatusIn(festivalId, List.of(ReportStatus.IN_PROGRESS)),
                reports.countByFestivalIdAndStatusIn(festivalId, List.of(ReportStatus.RESOLVED)),
                help.countByFestivalIdAndStatusIn(festivalId, List.of(HelpStatus.RECEIVED, HelpStatus.ASSIGNED)),
                help.countByFestivalIdAndStatusIn(festivalId, List.of(HelpStatus.RESOLVED)),
                avg == null ? null : Math.round(avg / 60));
        List<OpsSnapshot.CategoryCount> cats = reports.countByCategory(festivalId).stream()
                .map(row -> new OpsSnapshot.CategoryCount(((ReportCategory) row[0]).name(), (Long) row[1]))
                .sorted(Comparator.comparingLong(OpsSnapshot.CategoryCount::count).reversed()).toList();
        List<OpsSnapshot.RecentReport> recent = reports.findByFestivalSince(festivalId, Instant.now().minus(2, ChronoUnit.HOURS)).stream()
                .limit(15).map(r -> new OpsSnapshot.RecentReport(Objects.requireNonNullElse(zones.name(festivalId, r.getZoneId()), "Unknown"),
                        (r.getAiCategory() != null ? r.getAiCategory() : r.getCategory()).name(), ReportService.effective(r).name(),
                        r.getStatus().name(), Duration.between(r.getCreatedAt(), Instant.now()).toMinutes(), Text.truncate(r.getDescription(), 160)))
                .toList();
        List<String> openInsights = insights.findTop50ByFestivalIdAndStatusInOrderByCreatedAtDesc(festivalId, List.of(InsightStatus.OPEN)).stream()
                .limit(8).map(AiInsight::getTitle).toList();
        return new OpsSnapshot(f.getName(), Instant.now(), states, counts, cats, recent, openInsights);
    }

    private Map<UUID, Integer> activeByZone(UUID festivalId) {
        Map<UUID, Integer> m = new HashMap<>();
        for (Object[] row : reports.countActiveByZone(festivalId, ACTIVE)) m.put((UUID) row[0], ((Long) row[1]).intValue());
        return m;
    }

    private int densityOf(UUID festivalId, UUID zoneId) {
        return zones.find(festivalId, zoneId).map(z -> crowd.current(List.of(z)).getFirst().densityPct()).orElse(0);
    }

    private String evidence(AiModels.ZoneContext ctx, List<String> basedOn) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("basedOn", basedOn == null ? List.of() : basedOn.stream().limit(6).map(s -> Text.truncate(Text.cleanLine(s), 160)).toList());
        e.put("densityPct", ctx.densityPct());
        e.put("trend5min", ctx.trend());
        e.put("reportsLast30Min", ctx.recentReports().size());
        e.put("openHelpRequests", ctx.openHelpRequests());
        e.put("densitySource", "SIMULATED sensor feed");
        return json.writeValueAsString(e);
    }

    private static void fill(AiInsight i, Priority severity, String title, String summary, List<String> recs, String evidence, String provider) {
        i.setSeverity(severity == null ? Priority.MEDIUM : severity);
        i.setTitle(Objects.requireNonNullElse(Text.truncate(Text.cleanLine(title), 120), "Zone needs attention"));
        i.setSummary(Objects.requireNonNullElse(Text.truncate(Text.clean(summary), 600), ""));
        i.setRecommendation(recs == null || recs.isEmpty() ? null
                : recs.stream().limit(5).map(r -> Text.truncate(Text.cleanLine(r), 200)).filter(Objects::nonNull).collect(Collectors.joining("\n")));
        i.setEvidence(evidence);
        i.setProvider(provider);
        i.setStatus(InsightStatus.OPEN);
        i.setUpdatedAt(Instant.now());
    }

    public AiDtos.InsightView view(AiInsight i) {
        return new AiDtos.InsightView(i.getId(), i.getFestivalId(), i.getZoneId(), zones.name(i.getFestivalId(), i.getZoneId()), i.getKind(),
                i.getSeverity(), i.getTitle(), i.getSummary(),
                i.getRecommendation() == null ? List.of() : List.of(i.getRecommendation().split("\n")),
                i.getEvidence(), i.getProvider(), i.getStatus(), i.getCreatedAt(), i.getUpdatedAt());
    }

    private static <T> AiDtos.Generated<T> generated(Result<T> r) {
        return new AiDtos.Generated<>(r.value(), r.provider(), r.fallback(), Instant.now());
    }

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, int seconds, Supplier<T> compute) {
        CacheEntry e = cache.get(key);
        if (e != null && e.at().isAfter(Instant.now().minusSeconds(seconds))) return (T) e.value();
        T v = compute.get();
        cache.put(key, new CacheEntry(v, Instant.now()));
        return v;
    }

    public void clearCache() { cache.clear(); }
}
