package io.safewave.dashboard;

import io.safewave.team.TeamKind;
import java.util.Set;
import java.time.Duration;
import io.safewave.ticket.FestivalTicketRepository;
import io.safewave.ticket.TicketService;
import io.safewave.ai.*;
import io.safewave.alert.Alert;
import io.safewave.alert.AlertRepository;
import io.safewave.common.Priority;
import io.safewave.crowd.CrowdLevel;
import io.safewave.crowd.CrowdService;
import io.safewave.festival.Festival;
import io.safewave.festival.Zone;
import io.safewave.festival.ZoneDirectory;
import io.safewave.festival.ZoneKind;
import io.safewave.help.HelpRequest;
import io.safewave.help.HelpRequestRepository;
import io.safewave.help.HelpStatus;
import io.safewave.report.*;
import io.safewave.security.AccessService;
import io.safewave.security.OpsScope;
import io.safewave.help.HelpService;
import io.safewave.security.AuthUser;
import io.safewave.team.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class DashboardService {
    private static final List<ReportStatus> ACTIVE = List.of(ReportStatus.OPEN, ReportStatus.IN_PROGRESS);
    private static final List<HelpStatus> HELP_ACTIVE = List.of(HelpStatus.RECEIVED, HelpStatus.ASSIGNED);

    private final AccessService access;
    private final ReportRepository reports;
    private final ReportEventRepository reportEvents;
    private final HelpRequestRepository help;
    private final AlertRepository alerts;
    private final AiInsightRepository insights;
    private final TeamRepository teams;
    private final TeamMemberRepository members;
    private final InterventionRepository interventions;
    private final CrowdService crowd;
    private final ZoneDirectory zones;
    private final TicketService tickets;
    private final FestivalTicketRepository ticketRepo;
    private final io.safewave.festival.FestivalService festivals;
    private final io.safewave.crowd.CrowdMetricRepository crowdMetrics;

    public DashboardService(AccessService access, ReportRepository reports, ReportEventRepository reportEvents,
                            HelpRequestRepository help, AlertRepository alerts, AiInsightRepository insights, TeamRepository teams,
                            TeamMemberRepository members, InterventionRepository interventions, CrowdService crowd, ZoneDirectory zones,
                            TicketService tickets, FestivalTicketRepository ticketRepo,
                            io.safewave.festival.FestivalService festivals, io.safewave.crowd.CrowdMetricRepository crowdMetrics) {
        this.festivals = festivals;
        this.crowdMetrics = crowdMetrics;
        this.tickets = tickets;
        this.ticketRepo = ticketRepo;
        this.access = access;
        this.reports = reports;
        this.reportEvents = reportEvents;
        this.help = help;
        this.alerts = alerts;
        this.insights = insights;
        this.teams = teams;
        this.members = members;
        this.interventions = interventions;
        this.crowd = crowd;
        this.zones = zones;
    }

    public record Kpis(int activeReports, int openReports, int inProgressReports, int urgentReports, int openHelp,
                       int resolvedLast24h, Long avgResolutionMin, int staffOnDuty, int staffAvailable, int staffBusy,
                       int attendanceEstimate, int capacityTotal, int activeAlerts, int openInsights, long duplicatesMerged) {}

    public record ZoneRow(UUID zoneId, String name, ZoneKind kind, int densityPct, CrowdLevel level, int trend, int peopleEstimate,
                          int capacity, int activeReports, int openHelp, boolean flagged) {}

    public record ActivityItem(String type, String title, String detail, Priority severity, String refType, UUID refId, Instant at) {}

    public record Overview(Kpis kpis, List<ZoneRow> zones, Map<String, Long> categoriesLast24h, List<ActivityItem> activity,
                           String crowdSource, Instant generatedAt) {}

    public record Bucket(Instant at, Map<String, Long> counts) {}

    public record ZoneTrend(UUID zoneId, String name, List<CrowdService.TrendPoint> points) {}

    public record CategoryResolution(String category, long resolved, Long avgMinutes) {}

    public record ZoneCount(UUID zoneId, String name, long reports) {}

    public record TeamLoad(UUID teamId, String team, TeamKind kind, int members, int busy, int available, int offDuty, long completedLast24h) {}

    public record AiStats(long analyzed, long fallback, long agreed, long reclassified, long duplicates, long insightsLast24h, Double avgConfidence) {}

    /** Organiser view: ticket verification, who participants call, and how fast help arrives. */
    public record Organizer(long ticketsTotal, long ticketsVerified, Map<String, Long> helpByTeam, long helpResolved,
                            Long avgHelpResolutionMin, long helpWaitingOver10Min, long helpFromVerified) {}

    public record Analytics(int hours, Instant since, long bucketSeconds, List<Bucket> reports, List<Bucket> help, List<ZoneTrend> crowd,
                            List<CategoryResolution> resolution, List<ZoneCount> zoneRanking, List<TeamLoad> teams, AiStats ai,
                            Organizer organizer) {}

    public record ScopeView(boolean full, List<TeamKind> teams, List<String> topics, List<ReportCategory> reportCategories,
                            boolean lostFound, boolean insights, boolean manager) {}

    public ScopeView scope(AuthUser user, UUID festivalId) {
        OpsScope s = access.scope(user, festivalId);
        return new ScopeView(s.full(), s.teams().stream().sorted().toList(), s.topics(festivalId),
                s.reportCategories().stream().sorted().toList(), s.lostFound(), s.insights(), user.atLeast(io.safewave.user.Role.MANAGER));
    }

    @Transactional(readOnly = true)
    public Overview overview(AuthUser user, UUID festivalId) {
        OpsScope scope = access.scope(user, festivalId);
        Instant now = Instant.now();
        Instant dayAgo = now.minus(24, ChronoUnit.HOURS);
        List<Report> recent = reports.findByFestivalSince(festivalId, dayAgo).stream().filter(r -> ReportService.visible(scope, r)).toList();
        List<HelpRequest> helpActive = help.findForFestival(festivalId, HELP_ACTIVE).stream().filter(h -> HelpService.visible(scope, h)).toList();
        // Field teams only count their own work; management sees the whole festival.
        List<Report> scopedActive = scope.full() ? List.of() : reports.findForOps(festivalId, now.minus(72, ChronoUnit.HOURS)).stream()
                .filter(r -> r.getStatus().isActive() && ReportService.visible(scope, r)).toList();
        List<TeamMember> staff = members.findByFestival(festivalId);
        Set<UUID> staffUsers = new HashSet<>();
        int available = 0, busy = 0;
        Map<UUID, MemberStatus> perUser = new HashMap<>();
        for (TeamMember m : staff) {
            // A person can be in several teams; count them once with their "busiest" status.
            MemberStatus prev = perUser.get(m.getUser().getId());
            if (prev == null || m.getStatus() == MemberStatus.BUSY || (prev == MemberStatus.OFF_DUTY && m.getStatus() == MemberStatus.AVAILABLE)) {
                perUser.put(m.getUser().getId(), m.getStatus());
            }
            staffUsers.add(m.getUser().getId());
        }
        for (MemberStatus s : perUser.values()) {
            if (s == MemberStatus.AVAILABLE) available++;
            else if (s == MemberStatus.BUSY) busy++;
        }

        Map<UUID, Integer> activeByZone = new HashMap<>();
        Map<UUID, Integer> helpByZone = new HashMap<>();
        if (scope.full()) {
            for (Object[] row : reports.countActiveByZone(festivalId, ACTIVE)) activeByZone.put((UUID) row[0], ((Long) row[1]).intValue());
        } else {
            for (Report r : scopedActive) if (r.getZoneId() != null) activeByZone.merge(r.getZoneId(), 1, Integer::sum);
        }
        for (HelpRequest h : helpActive) if (h.getZoneId() != null) helpByZone.merge(h.getZoneId(), 1, Integer::sum);
        List<AiInsight> openInsights = scope.insights()
                ? insights.findTop50ByFestivalIdAndStatusInOrderByCreatedAtDesc(festivalId, List.of(InsightStatus.OPEN)) : List.of();
        Set<UUID> flagged = openInsights.stream().map(AiInsight::getZoneId).filter(Objects::nonNull).collect(Collectors.toSet());

        List<Zone> zs = zones.zones(festivalId);
        Map<UUID, Zone> zmap = zones.map(festivalId);
        List<ZoneRow> rows = new ArrayList<>();
        int attendance = 0, capacity = 0;
        for (CrowdService.ZoneCrowd c : crowd.current(zs)) {
            Zone z = zmap.get(c.zoneId());
            attendance += c.peopleEstimate();
            capacity += z.getCapacity();
            rows.add(new ZoneRow(z.getId(), z.getName(), z.getKind(), c.densityPct(), c.level(), c.trend(), c.peopleEstimate(),
                    z.getCapacity(), activeByZone.getOrDefault(z.getId(), 0), helpByZone.getOrDefault(z.getId(), 0), flagged.contains(z.getId())));
        }

        int open = scope.full() ? (int) reports.countByFestivalIdAndStatusIn(festivalId, List.of(ReportStatus.OPEN))
                : (int) scopedActive.stream().filter(r -> r.getStatus() == ReportStatus.OPEN).count();
        int inProgress = scope.full() ? (int) reports.countByFestivalIdAndStatusIn(festivalId, List.of(ReportStatus.IN_PROGRESS))
                : (int) scopedActive.stream().filter(r -> r.getStatus() == ReportStatus.IN_PROGRESS).count();
        int urgent = (int) recent.stream().filter(r -> r.getStatus().isActive() && ReportService.effective(r).ordinal() >= Priority.HIGH.ordinal()).count();
        int resolved24 = (int) recent.stream().filter(r -> r.getStatus() == ReportStatus.RESOLVED).count();
        Double avg = scope.full() ? reports.averageResolutionSeconds(festivalId)
                : recent.stream().filter(r -> r.getResolvedAt() != null)
                        .mapToLong(r -> Duration.between(r.getCreatedAt(), r.getResolvedAt()).toSeconds()).average().stream().boxed().findFirst().orElse(null);
        Kpis kpis = new Kpis(open + inProgress, open, inProgress, urgent, helpActive.size(), resolved24,
                avg == null ? null : Math.round(avg / 60), available + busy, available, busy, attendance, capacity,
                alerts.findActive(festivalId, now).size(), openInsights.size(),
                scope.full() ? reports.countByFestivalIdAndDuplicateOfIdIsNotNull(festivalId) : recent.stream().filter(r -> r.getDuplicateOfId() != null).count());

        Map<String, Long> cats = new LinkedHashMap<>();
        for (ReportCategory c : ReportCategory.values()) if (scope.reportCategories().contains(c)) cats.put(c.name(), 0L);
        recent.forEach(r -> cats.merge((r.getAiCategory() != null ? r.getAiCategory() : r.getCategory()).name(), 1L, Long::sum));

        return new Overview(kpis, rows, cats, activity(scope, festivalId, now.minus(6, ChronoUnit.HOURS), openInsights), "SIMULATED", now);
    }

    private List<ActivityItem> activity(OpsScope scope, UUID festivalId, Instant since, List<AiInsight> openInsights) {
        List<ActivityItem> items = new ArrayList<>();
        List<ReportEvent> evts = reportEvents.findRecentForFestival(festivalId, since,
                List.of(ReportEventKind.CREATED, ReportEventKind.ASSIGNED, ReportEventKind.STATUS_CHANGED, ReportEventKind.PUBLIC_UPDATE),
                PageRequest.of(0, 30));
        Map<UUID, Report> rmap = reports.findAllById(evts.stream().map(ReportEvent::getReportId).collect(Collectors.toSet())).stream()
                .collect(Collectors.toMap(Report::getId, r -> r));
        for (ReportEvent e : evts) {
            Report r = rmap.get(e.getReportId());
            if (r == null || !ReportService.visible(scope, r)) continue;
            String where = Objects.requireNonNullElse(zones.name(festivalId, r.getZoneId()), "Unknown zone");
            String cat = (r.getAiCategory() != null ? r.getAiCategory() : r.getCategory()).label();
            String title = switch (e.getKind()) {
                case CREATED -> "New report · " + cat;
                case ASSIGNED -> "Assigned · " + cat;
                case STATUS_CHANGED -> "Status · " + r.getStatus().name().replace('_', ' ').toLowerCase();
                case PUBLIC_UPDATE -> "Update sent to participants";
                default -> e.getKind().name();
            };
            String detail = e.getKind() == ReportEventKind.ASSIGNED ? e.getMessage() + " · " + where : where;
            items.add(new ActivityItem("report", title, detail, ReportService.effective(r), "report", r.getId(), e.getCreatedAt()));
        }
        for (HelpRequest h : help.findByFestivalSince(festivalId, since)) {
            if (!HelpService.visible(scope, h)) continue;
            items.add(new ActivityItem("help", "Help request · " + h.getKind().label(),
                    Objects.requireNonNullElse(zones.name(festivalId, h.getZoneId()), "Location not shared"), h.getPriority(), "help", h.getId(), h.getCreatedAt()));
        }
        for (Alert a : alerts.findTop100ByFestivalIdOrderByPublishedAtDesc(festivalId)) {
            if (a.getPublishedAt().isBefore(since)) break;
            items.add(new ActivityItem("alert", "Alert published · " + a.getTitle(), a.getPriority().name().toLowerCase(),
                    a.getPriority() == io.safewave.alert.AlertPriority.CRITICAL ? Priority.CRITICAL : Priority.MEDIUM, "alert", a.getId(), a.getPublishedAt()));
        }
        for (AiInsight i : openInsights) {
            items.add(new ActivityItem("insight", "AI attention · " + i.getTitle(), i.getProvider(), i.getSeverity(), "insight", i.getId(), i.getCreatedAt()));
        }
        items.sort(Comparator.comparing(ActivityItem::at).reversed());
        return items.stream().limit(30).toList();
    }

    @Transactional(readOnly = true)
    public Analytics analytics(AuthUser user, UUID festivalId, int hoursParam) {
        // Field teams get the same charts limited to their own work; festival-wide organiser and AI
        // statistics stay with management.
        OpsScope scope = access.scope(user, festivalId);
        Instant now = Instant.now();
        int hours;
        Instant since;
        if (hoursParam <= 0) {
            // Whole event: from the festival start (or the first recorded data), at most 7 days back.
            hours = 0;
            Festival f = festivals.require(festivalId);
            Instant start = f.getStartsAt() != null && f.getStartsAt().isBefore(now) ? f.getStartsAt() : now.minus(48, ChronoUnit.HOURS);
            Instant first = crowdMetrics.firstReading(zones.zones(festivalId).stream().map(Zone::getId).toList());
            if (first != null && first.isAfter(start)) start = first;
            Instant floor = now.minus(7, ChronoUnit.DAYS);
            since = start.isBefore(floor) ? floor : start.isAfter(now.minus(1, ChronoUnit.HOURS)) ? now.minus(1, ChronoUnit.HOURS) : start;
        } else {
            hours = Math.clamp(hoursParam, 1, 48);
            since = now.minus(hours, ChronoUnit.HOURS);
        }
        // About 24 columns whatever the range: 15 min for 6 h, 1 h for 24 h, 2 h for 48 h.
        long bucket = hours > 0 && hours <= 3 ? 900 : niceBucket(Duration.between(since, now).toSeconds() / 24);
        long crowdBucket = hours > 0 && hours <= 3 ? 300 : bucket;

        List<Report> rs = reports.findByFestivalSince(festivalId, since).stream().filter(r -> ReportService.visible(scope, r)).toList();
        TreeMap<Long, Map<String, Long>> rb = emptyBuckets(since, now, bucket);
        rs.forEach(r -> rb.computeIfAbsent(floor(r.getCreatedAt(), bucket), k -> new LinkedHashMap<>())
                .merge((r.getAiCategory() != null ? r.getAiCategory() : r.getCategory()).name(), 1L, Long::sum));
        TreeMap<Long, Map<String, Long>> hb = emptyBuckets(since, now, bucket);
        List<HelpRequest> hs = help.findByFestivalSince(festivalId, since).stream().filter(h -> HelpService.visible(scope, h)).toList();
        hs.forEach(h -> hb.computeIfAbsent(floor(h.getCreatedAt(), bucket), k -> new LinkedHashMap<>())
                .merge(h.getKind().name(), 1L, Long::sum));

        Map<UUID, Zone> zmap = zones.map(festivalId);
        List<ZoneTrend> trends = crowd.trends(festivalId, since, crowdBucket).entrySet().stream()
                .map(e -> new ZoneTrend(e.getKey(), zmap.get(e.getKey()).getName(), e.getValue())).toList();

        List<CategoryResolution> resolution = reports.resolutionByCategory(festivalId).stream()
                .map(row -> new CategoryResolution((String) row[0], ((Number) row[1]).longValue(),
                        row[2] == null ? null : Math.round(((Number) row[2]).doubleValue() / 60)))
                .filter(c -> scope.full() || scope.reportCategories().stream().anyMatch(rc -> rc.name().equals(c.category())))
                .sorted(Comparator.comparing(CategoryResolution::category)).toList();

        Map<UUID, Long> byZone = rs.stream().filter(r -> r.getZoneId() != null).collect(Collectors.groupingBy(Report::getZoneId, Collectors.counting()));
        List<ZoneCount> ranking = zmap.values().stream().map(z -> new ZoneCount(z.getId(), z.getName(), byZone.getOrDefault(z.getId(), 0L)))
                .sorted(Comparator.comparingLong(ZoneCount::reports).reversed()).toList();

        Map<UUID, Long> completed = new HashMap<>();
        for (Object[] row : interventions.countCompletedByTeam(festivalId, now.minus(24, ChronoUnit.HOURS))) completed.put((UUID) row[0], (Long) row[1]);
        Map<UUID, List<TeamMember>> byTeam = members.findByFestival(festivalId).stream().collect(Collectors.groupingBy(m -> m.getTeam().getId()));
        List<TeamLoad> loads = teams.findByFestivalIdOrderByName(festivalId).stream().filter(t -> scope.full() || scope.teams().contains(t.getKind())).map(t -> {
            List<TeamMember> ms = byTeam.getOrDefault(t.getId(), List.of());
            return new TeamLoad(t.getId(), t.getName(), t.getKind(), ms.size(),
                    (int) ms.stream().filter(m -> m.getStatus() == MemberStatus.BUSY).count(),
                    (int) ms.stream().filter(m -> m.getStatus() == MemberStatus.AVAILABLE).count(),
                    (int) ms.stream().filter(m -> m.getStatus() == MemberStatus.OFF_DUTY).count(),
                    completed.getOrDefault(t.getId(), 0L));
        }).toList();

        Double conf = reports.averageAiConfidence(festivalId);
        AiStats ai = new AiStats(reports.countByFestivalIdAndAiStatus(festivalId, AiStatus.DONE) + reports.countByFestivalIdAndAiStatus(festivalId, AiStatus.FALLBACK),
                reports.countByFestivalIdAndAiStatus(festivalId, AiStatus.FALLBACK), reports.countAiAgreement(festivalId),
                reports.countAiReclassified(festivalId), reports.countByFestivalIdAndDuplicateOfIdIsNotNull(festivalId),
                insights.countByFestivalIdAndCreatedAtAfter(festivalId, now.minus(24, ChronoUnit.HOURS)),
                conf == null ? null : Math.round(conf * 100) / 100.0);

        Map<String, Long> byTeamWanted = new LinkedHashMap<>();
        for (TeamKind k : List.of(TeamKind.MEDICAL, TeamKind.SECURITY, TeamKind.OPERATIONS, TeamKind.INFO)) byTeamWanted.put(k.name(), 0L);
        hs.forEach(h -> byTeamWanted.merge(h.getRequestedTeam() != null ? h.getRequestedTeam().name() : TeamKind.INFO.name(), 1L, Long::sum));
        List<HelpRequest> resolvedHelp = hs.stream().filter(h -> h.getResolvedAt() != null).toList();
        Long avgHelp = resolvedHelp.isEmpty() ? null : Math.round(resolvedHelp.stream()
                .mapToLong(h -> Duration.between(h.getCreatedAt(), h.getResolvedAt()).toSeconds()).average().orElse(0) / 60);
        long waiting = help.findByFestivalSince(festivalId, now.minus(24, ChronoUnit.HOURS)).stream()
                .filter(h -> h.getStatus() == HelpStatus.RECEIVED && h.getCreatedAt().isBefore(now.minus(10, ChronoUnit.MINUTES))).count();
        Set<UUID> verified = tickets.verified(festivalId, hs.stream().map(HelpRequest::getRequesterId).collect(Collectors.toSet()));
        Organizer organizer = new Organizer(ticketRepo.countByFestivalId(festivalId), ticketRepo.countByFestivalIdAndUserIdIsNotNull(festivalId),
                byTeamWanted, resolvedHelp.size(), avgHelp, waiting, hs.stream().filter(h -> verified.contains(h.getRequesterId())).count());

        return new Analytics(hours, since, bucket, toBuckets(rb), toBuckets(hb), trends, resolution, ranking, loads,
                scope.full() ? ai : null, scope.full() ? organizer : null);
    }

    private static long niceBucket(long target) {
        for (long b : new long[] {900, 1800, 3600, 7200, 10800, 21600, 43200, 86400}) if (b >= target) return b;
        return 86400;
    }

    private static long floor(Instant t, long bucket) { return t.getEpochSecond() / bucket * bucket; }

    private static TreeMap<Long, Map<String, Long>> emptyBuckets(Instant since, Instant now, long bucket) {
        TreeMap<Long, Map<String, Long>> m = new TreeMap<>();
        for (long b = floor(since, bucket); b <= now.getEpochSecond(); b += bucket) m.put(b, new LinkedHashMap<>());
        return m;
    }

    private static List<Bucket> toBuckets(TreeMap<Long, Map<String, Long>> m) {
        return m.entrySet().stream().map(e -> new Bucket(Instant.ofEpochSecond(e.getKey()), e.getValue())).toList();
    }
}
