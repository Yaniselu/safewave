package io.safewave.report;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Priority;
import io.safewave.common.Text;
import io.safewave.festival.*;
import io.safewave.files.ImageService;
import io.safewave.notification.NotificationKind;
import io.safewave.notification.NotificationService;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.OpsScope;
import io.safewave.team.TeamKind;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.team.DispatchService;
import io.safewave.team.MemberRef;
import io.safewave.team.TeamMember;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class ReportService {
    private static final List<ReportStatus> ACTIVE = List.of(ReportStatus.OPEN, ReportStatus.IN_PROGRESS);

    private final ReportRepository reports;
    private final ReportEventRepository events;
    private final FestivalService festivals;
    private final ZoneDirectory zones;
    private final ImageService images;
    private final AccessService access;
    private final DispatchService dispatch;
    private final NotificationService notifications;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final UserRepository users;
    private final AuditService audit;
    private final ApplicationEventPublisher eventsBus;

    public ReportService(ReportRepository reports, ReportEventRepository events, FestivalService festivals, ZoneDirectory zones,
                         ImageService images, AccessService access, DispatchService dispatch, NotificationService notifications,
                         RealtimePublisher realtime, RateLimiter limiter, UserRepository users, AuditService audit,
                         ApplicationEventPublisher eventsBus) {
        this.reports = reports;
        this.events = events;
        this.festivals = festivals;
        this.zones = zones;
        this.images = images;
        this.access = access;
        this.dispatch = dispatch;
        this.notifications = notifications;
        this.realtime = realtime;
        this.limiter = limiter;
        this.users = users;
        this.audit = audit;
        this.eventsBus = eventsBus;
    }

    // ------------------------------------------------------------------ participants

    @Transactional
    public ReportDtos.MyReport create(AuthUser user, UUID festivalId, ReportCategory category, String rawDescription,
                                      UUID zoneId, Double lat, Double lng, MultipartFile photo) {
        limiter.require("report:" + user.id(), 5, 10);
        Festival f = festivals.require(festivalId);
        if (f.getStatus() == FestivalStatus.ENDED) throw ApiException.badRequest("This festival has ended");
        if (category == null) throw ApiException.badRequest("Choose a category");
        String description = Text.clean(rawDescription);
        if (description != null && description.length() > 500) throw ApiException.badRequest("Description is limited to 500 characters");
        if (category == ReportCategory.OTHER && description == null) throw ApiException.badRequest("Please describe the issue");
        if ((lat == null) != (lng == null)) throw ApiException.badRequest("Location must include latitude and longitude");
        if (lat != null && (!Double.isFinite(lat) || !Double.isFinite(lng) || !zones.nearFestival(f, lat, lng))) {
            throw ApiException.badRequest("The selected location is outside the festival area");
        }

        Zone zone = null;
        if (zoneId != null) zone = zones.find(festivalId, zoneId).orElseThrow(() -> ApiException.badRequest("Unknown zone"));
        else if (lat != null) zone = zones.locate(festivalId, lat, lng).orElse(null);

        Report r = new Report();
        r.setFestivalId(festivalId);
        r.setReporterId(user.id());
        r.setCategory(category);
        r.setDescription(description);
        r.setZoneId(zone == null ? null : zone.getId());
        if (lat != null) {
            // ~1 m precision is plenty for operations and avoids storing more than needed.
            r.setLat(Math.round(lat * 1e5) / 1e5);
            r.setLng(Math.round(lng * 1e5) / 1e5);
        }
        r.setPriority(defaultPriority(category));
        if (photo != null && !photo.isEmpty()) r.setPhotoFileId(images.store(photo, user.id()).getId());
        reports.save(r);
        events.save(ReportEvent.of(r.getId(), user.id(), ReportEventKind.CREATED, "Report received. Our team will review it shortly.", false));

        realtime.toOps(festivalId, "report.created", toOps(r, Map.of(), Map.of(user.id(), user.name())), audience(r));
        eventsBus.publishEvent(new ReportCreatedEvent(r.getId()));
        return toMine(r, events.findByReportIdAndInternalFalseOrderByCreatedAtAsc(r.getId()));
    }

    @Transactional(readOnly = true)
    public List<ReportDtos.MyReport> mine(AuthUser user) {
        return reports.findByReporterIdOrderByCreatedAtDesc(user.id(), PageRequest.of(0, 50)).stream()
                .map(r -> toMine(r, List.of())).toList();
    }

    @Transactional(readOnly = true)
    public ReportDtos.MyReport myReport(AuthUser user, UUID id) {
        Report r = reports.findById(id).filter(x -> x.getReporterId().equals(user.id()))
                .orElseThrow(() -> ApiException.notFound("Report"));
        return toMine(r, events.findByReportIdAndInternalFalseOrderByCreatedAtAsc(id));
    }

    static Priority defaultPriority(ReportCategory c) {
        return switch (c) {
            case MEDICAL -> Priority.HIGH;
            case CROWDED_AREA, INFRASTRUCTURE -> Priority.MEDIUM;
            case LONG_QUEUE, LOST_ITEM, OTHER -> Priority.LOW;
        };
    }

    // ------------------------------------------------------------------ organizers

    @Transactional(readOnly = true)
    public List<ReportDtos.OpsReport> list(AuthUser user, UUID festivalId, ReportStatus status, ReportCategory category,
                                           UUID zoneId, Priority minPriority, String query, Integer hours) {
        OpsScope scope = access.scope(user, festivalId);
        Instant since = Instant.now().minus(hours == null ? 24 : Math.clamp(hours, 1, 72), ChronoUnit.HOURS);
        String q = query == null ? null : query.trim().toLowerCase(Locale.ROOT);
        List<Report> rows = reports.findForOps(festivalId, since).stream()
                .filter(r -> visible(scope, r))
                .filter(r -> status == null ? r.getStatus() != ReportStatus.DISMISSED || zoneId != null : r.getStatus() == status)
                .filter(r -> category == null || r.getCategory() == category || r.getAiCategory() == category)
                .filter(r -> zoneId == null || zoneId.equals(r.getZoneId()))
                .filter(r -> minPriority == null || effective(r).ordinal() >= minPriority.ordinal())
                .filter(r -> q == null || q.isEmpty() || (r.getDescription() != null && r.getDescription().toLowerCase(Locale.ROOT).contains(q)))
                .sorted(Comparator.comparing((Report r) -> !r.getStatus().isActive())
                        .thenComparing(r -> -effective(r).ordinal())
                        .thenComparing(Report::getCreatedAt, Comparator.reverseOrder()))
                .limit(300).toList();
        return toOpsList(rows);
    }

    @Transactional(readOnly = true)
    public ReportDtos.OpsReportDetail detail(AuthUser user, UUID id) {
        Report r = requireOps(user, id);
        OpsScope scope = access.scope(user, r.getFestivalId());
        List<ReportEvent> evts = events.findByReportIdOrderByCreatedAtAsc(id);
        Map<UUID, String> names = names(evts.stream().map(ReportEvent::getActorId).filter(Objects::nonNull).toList());
        List<ReportDtos.EventView> timeline = evts.stream().map(e -> new ReportDtos.EventView(e.getId(), e.getKind(), e.getMessage(),
                e.isInternal(), e.getActorId() == null ? "SafeWave AI" : names.getOrDefault(e.getActorId(), "Participant"), e.getCreatedAt())).toList();
        List<Report> similar = r.getZoneId() == null ? List.of()
                : reports.findByZoneSince(r.getFestivalId(), r.getZoneId(), r.getCreatedAt().minus(45, ChronoUnit.MINUTES)).stream()
                .filter(x -> !x.getId().equals(r.getId()) && x.getCreatedAt().isBefore(r.getCreatedAt().plus(45, ChronoUnit.MINUTES)))
                .filter(x -> x.getCategory() == r.getCategory() || x.getAiCategory() == effectiveCategory(r))
                .filter(x -> visible(scope, x))
                .limit(10).toList();
        List<Report> dups = reports.findByDuplicateOfIdOrderByCreatedAtDesc(r.getId()).stream().filter(x -> visible(scope, x)).toList();
        return new ReportDtos.OpsReportDetail(toOpsList(List.of(r)).getFirst(), timeline, toOpsList(similar), toOpsList(dups));
    }

    @Transactional
    public ReportDtos.OpsReport update(AuthUser user, UUID id, ReportDtos.UpdateRequest req) {
        Report r = requireOps(user, id);
        if (req.priority() != null && req.priority() != r.getPriority()) {
            Priority old = r.getPriority();
            r.setPriority(req.priority());
            events.save(ReportEvent.of(id, user.id(), ReportEventKind.PRIORITY_CHANGED, "Priority " + old + " → " + req.priority(), true));
        }
        if (req.status() != null && req.status() != r.getStatus()) changeStatus(user, r, req.status());
        audit.record(user.id(), "report.update", "report", id, req.toString());
        return pushUpdated(r);
    }

    @Transactional
    public ReportDtos.OpsReport assign(AuthUser user, UUID id, UUID memberId) {
        Report r = requireOps(user, id);
        TeamMember m = dispatch.requireMember(memberId, r.getFestivalId());
        boolean self = m.getUser().getId().equals(user.id());
        if (!self && !user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
        if (!r.getStatus().isActive()) throw ApiException.conflict("Reopen the report before assigning it");
        dispatch.dispatch(m, r.getId(), null, user.id());
        r.setAssignee(m);
        events.save(ReportEvent.of(id, user.id(), ReportEventKind.ASSIGNED,
                "Assigned to " + m.getUser().getDisplayName() + " (" + m.getTeam().getName() + ")", true));
        if (r.getStatus() == ReportStatus.OPEN) {
            r.setStatus(ReportStatus.IN_PROGRESS);
            events.save(ReportEvent.of(id, user.id(), ReportEventKind.STATUS_CHANGED, "A team member is on it.", false));
            notifyReporters(r, "Your report is being handled", "A " + m.getTeam().getName() + " team member is on it.");
        }
        if (!self) {
            notifications.notify(m.getUser().getId(), NotificationKind.SYSTEM, "New assignment",
                    r.getCategory().label() + (r.getZoneId() != null ? " · " + zones.name(r.getFestivalId(), r.getZoneId()) : ""), "report", r.getId());
        }
        audit.record(user.id(), "report.assign", "report", id, "member=" + memberId);
        return pushUpdated(r);
    }

    @Transactional
    public ReportDtos.OpsReport addNote(AuthUser user, UUID id, String message) {
        Report r = requireOps(user, id);
        events.save(ReportEvent.of(id, user.id(), ReportEventKind.NOTE, requireText(message), true));
        return pushUpdated(r);
    }

    /** A message every participant who reported this issue (including duplicates) will see. */
    @Transactional
    public ReportDtos.OpsReport publishUpdate(AuthUser user, UUID id, String message) {
        Report r = requireOps(user, id);
        String text = requireText(message);
        events.save(ReportEvent.of(id, user.id(), ReportEventKind.PUBLIC_UPDATE, text, false));
        notifyReporters(r, "Update on your report", text);
        audit.record(user.id(), "report.public_update", "report", id, null);
        return pushUpdated(r);
    }

    private void changeStatus(AuthUser user, Report r, ReportStatus status) {
        r.setStatus(status);
        String publicMessage = switch (status) {
            case OPEN -> "The report was reopened.";
            case IN_PROGRESS -> "Our team is working on it.";
            case RESOLVED -> "Resolved. Thank you for helping keep the festival safe!";
            case DISMISSED -> "Reviewed by the team. No further action was needed.";
        };
        events.save(ReportEvent.of(r.getId(), user.id(), ReportEventKind.STATUS_CHANGED, publicMessage, false));
        if (status == ReportStatus.RESOLVED || status == ReportStatus.DISMISSED) {
            r.setResolvedAt(Instant.now());
            dispatch.completeAll(r.getId(), null);
            // Duplicates follow their primary report.
            for (Report d : reports.findByDuplicateOfIdOrderByCreatedAtDesc(r.getId())) {
                if (d.getStatus().isActive()) {
                    d.setStatus(status);
                    d.setResolvedAt(Instant.now());
                    events.save(ReportEvent.of(d.getId(), user.id(), ReportEventKind.STATUS_CHANGED, publicMessage, false));
                }
            }
        } else {
            r.setResolvedAt(null);
        }
        notifyReporters(r, status == ReportStatus.RESOLVED ? "Report resolved" : "Report status updated", publicMessage);
    }

    private void notifyReporters(Report r, String title, String body) {
        Set<UUID> reporters = new LinkedHashSet<>();
        reporters.add(r.getReporterId());
        reports.findByDuplicateOfIdOrderByCreatedAtDesc(r.getId()).forEach(d -> reporters.add(d.getReporterId()));
        for (UUID u : reporters) notifications.notify(u, NotificationKind.REPORT_UPDATE, title, body, "report", r.getId());
    }

    private ReportDtos.OpsReport pushUpdated(Report r) {
        ReportDtos.OpsReport view = toOpsList(List.of(r)).getFirst();
        realtime.toOps(r.getFestivalId(), "report.updated", view, audience(r));
        return view;
    }

    private Report requireOps(AuthUser user, UUID id) {
        Report r = reports.findDetailed(id).orElseThrow(() -> ApiException.notFound("Report"));
        OpsScope scope = access.scopeOrNull(user, r.getFestivalId());
        // Out of scope looks exactly like "does not exist": no hint that the report is there.
        if (scope == null || !visible(scope, r)) throw ApiException.notFound("Report");
        return r;
    }

    /** Whether this staff member's team(s) work on this report (or it was assigned to them). */
    public static boolean visible(OpsScope scope, Report r) {
        TeamMember a = r.getAssignee();
        return scope.seesReport(r.getCategory(), r.getAiCategory(), a == null ? null : a.getUser().getId(), a == null ? null : a.getTeam().getKind());
    }

    /** Field teams that receive live events about this report. */
    public static Set<TeamKind> audience(Report r) {
        Set<TeamKind> out = OpsScope.audienceFor(r.getCategory(), r.getAiCategory());
        if (r.getAssignee() != null) out.add(r.getAssignee().getTeam().getKind());
        return out;
    }

    private static String requireText(String message) {
        String t = Text.clean(message);
        if (t == null) throw ApiException.badRequest("Message is required");
        if (t.length() > 500) throw ApiException.badRequest("Message is limited to 500 characters");
        return t;
    }

    // ------------------------------------------------------------------ mapping

    public static Priority effective(Report r) {
        return r.getPriority().max(r.getAiPriority());
    }

    private static ReportCategory effectiveCategory(Report r) {
        return r.getAiCategory() != null ? r.getAiCategory() : r.getCategory();
    }

    public List<ReportDtos.OpsReport> toOpsList(List<Report> rows) {
        if (rows.isEmpty()) return List.of();
        Map<UUID, Long> dupCounts = new HashMap<>();
        for (Object[] row : reports.countDuplicatesFor(rows.stream().map(Report::getId).toList())) dupCounts.put((UUID) row[0], (Long) row[1]);
        Map<UUID, String> names = names(rows.stream().map(Report::getReporterId).distinct().toList());
        return rows.stream().map(r -> toOps(r, dupCounts, names)).toList();
    }

    private ReportDtos.OpsReport toOps(Report r, Map<UUID, Long> dupCounts, Map<UUID, String> names) {
        ReportDtos.AiView ai = new ReportDtos.AiView(r.getAiStatus(), r.getAiCategory(), r.getAiPriority(), r.getAiConfidence(),
                r.getAiReasoning(), r.getAiProvider(), r.getAiAnalyzedAt());
        return new ReportDtos.OpsReport(r.getId(), r.getFestivalId(), r.getZoneId(), zones.name(r.getFestivalId(), r.getZoneId()),
                r.getCategory(), r.getCategory().label(), r.getDescription(), photoUrl(r), r.getLat(), r.getLng(), r.getStatus(),
                r.getPriority(), effective(r), ai, r.getDuplicateOfId(), dupCounts.getOrDefault(r.getId(), 0L),
                MemberRef.of(r.getAssignee()), names.getOrDefault(r.getReporterId(), "Participant"), r.isDemoData(),
                r.getCreatedAt(), r.getUpdatedAt(), r.getResolvedAt());
    }

    private ReportDtos.MyReport toMine(Report r, List<ReportEvent> publicEvents) {
        return new ReportDtos.MyReport(r.getId(), r.getFestivalId(), r.getCategory(), r.getCategory().label(), r.getDescription(),
                r.getZoneId(), zones.name(r.getFestivalId(), r.getZoneId()), r.getStatus(), photoUrl(r), r.getCreatedAt(), r.getUpdatedAt(),
                publicEvents.stream().map(e -> new ReportDtos.EventView(e.getId(), e.getKind(), e.getMessage(), false,
                        e.getKind() == ReportEventKind.CREATED ? "You" : "Festival team", e.getCreatedAt())).toList());
    }

    private static String photoUrl(Report r) {
        return r.getPhotoFileId() == null ? null : "/api/files/" + r.getPhotoFileId();
    }

    private Map<UUID, String> names(Collection<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        return users.findAllById(ids).stream().collect(Collectors.toMap(User::getId, User::getDisplayName, (a, b) -> a));
    }

    static <T> Map<UUID, T> index(Collection<T> items, Function<T, UUID> key) {
        return items.stream().collect(Collectors.toMap(key, x -> x, (a, b) -> a));
    }
}
