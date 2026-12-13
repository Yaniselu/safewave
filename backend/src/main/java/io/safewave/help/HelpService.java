package io.safewave.help;

import java.util.Set;

import io.safewave.ticket.TicketService;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Priority;
import io.safewave.common.Text;
import io.safewave.festival.*;
import io.safewave.notification.NotificationKind;
import io.safewave.notification.NotificationService;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.OpsScope;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.team.*;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Help requests route participants to on-site staff. They complement, never replace, emergency
 * services: every confirmation repeats the 112 instruction.
 */
@Service
public class HelpService {
    static final String EMERGENCY_NOTE = "If anyone's life is in danger, call 112 now.";

    private final HelpRequestRepository requests;
    private final FestivalService festivals;
    private final ZoneDirectory zones;
    private final AccessService access;
    private final DispatchService dispatch;
    private final TeamRepository teams;
    private final NotificationService notifications;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final UserRepository users;
    private final AuditService audit;
    private final TeamMemberRepository members;
    private final TicketService tickets;

    public HelpService(HelpRequestRepository requests, FestivalService festivals, ZoneDirectory zones, AccessService access,
                       DispatchService dispatch, TeamRepository teams, NotificationService notifications,
                       RealtimePublisher realtime, RateLimiter limiter, UserRepository users, AuditService audit,
                       TeamMemberRepository members, TicketService tickets) {
        this.members = members;
        this.tickets = tickets;
        this.requests = requests;
        this.festivals = festivals;
        this.zones = zones;
        this.access = access;
        this.dispatch = dispatch;
        this.teams = teams;
        this.notifications = notifications;
        this.realtime = realtime;
        this.limiter = limiter;
        this.users = users;
        this.audit = audit;
    }

    @Transactional
    public HelpDtos.MyHelpRequest create(AuthUser user, UUID festivalId, HelpDtos.CreateRequest req) {
        limiter.require("help:" + user.id(), 3, 6);
        Festival f = festivals.require(festivalId);
        if (f.getStatus() == FestivalStatus.ENDED) throw ApiException.badRequest("This festival has ended");
        String description = Text.clean(req.description());
        if (req.kind() == HelpKind.OTHER && description == null) throw ApiException.badRequest("Please tell us what you need");

        HelpRequest h = new HelpRequest();
        h.setFestivalId(festivalId);
        h.setRequesterId(user.id());
        h.setKind(req.kind());
        h.setDescription(description);
        if (req.requestedTeam() == TeamKind.COMMAND) throw ApiException.badRequest("Choose medics, security, operations or info");
        TeamKind wanted = req.requestedTeam() != null ? req.requestedTeam() : HelpRequest.defaultTeam(req.kind());
        h.setRequestedTeam(wanted);
        h.setPriority(switch (req.kind()) {
            case INJURY, UNWELL, LOST_PERSON, UNSAFE -> Priority.HIGH;
            case ACCESSIBILITY, OTHER -> wanted == TeamKind.MEDICAL || wanted == TeamKind.SECURITY ? Priority.HIGH : Priority.MEDIUM;
        });

        Zone zone = req.zoneId() == null ? null : zones.find(festivalId, req.zoneId()).orElseThrow(() -> ApiException.badRequest("Unknown zone"));
        // Location is stored only with explicit consent, and purged after the request is resolved.
        if (Boolean.TRUE.equals(req.shareLocation())) {
            if (req.lat() == null || req.lng() == null || !Double.isFinite(req.lat()) || !Double.isFinite(req.lng())) {
                throw ApiException.badRequest("Location sharing is on but no location was provided");
            }
            if (!zones.nearFestival(f, req.lat(), req.lng())) throw ApiException.badRequest("Your location appears to be outside the festival area");
            h.setLocationConsent(true);
            h.setLat(Math.round(req.lat() * 1e5) / 1e5);
            h.setLng(Math.round(req.lng() * 1e5) / 1e5);
            if (zone == null) zone = zones.locate(festivalId, req.lat(), req.lng()).orElse(null);
        }
        h.setZoneId(zone == null ? null : zone.getId());
        requests.save(h);

        notifications.notify(user.id(), NotificationKind.HELP_UPDATE, "Help request received",
                "Our team has your request and will respond as soon as possible. " + EMERGENCY_NOTE, "help", h.getId());
        realtime.toOps(festivalId, "help.created", toOps(h, Map.of(user.id(), user.name()), tickets.verified(festivalId, List.of(user.id()))), audience(h));
        alertTeam(h, zone);
        audit.record(user.id(), "help.create", "help_request", h.getId(), req.kind().name());
        return toMine(h);
    }

    @Transactional(readOnly = true)
    public List<HelpDtos.MyHelpRequest> mine(AuthUser user) {
        return requests.findByRequesterIdOrderByCreatedAtDesc(user.id(), PageRequest.of(0, 30)).stream().map(this::toMine).toList();
    }

    @Transactional(readOnly = true)
    public HelpDtos.MyHelpRequest myRequest(AuthUser user, UUID id) {
        return requests.findDetailed(id).filter(h -> h.getRequesterId().equals(user.id())).map(this::toMine)
                .orElseThrow(() -> ApiException.notFound("Help request"));
    }

    // ------------------------------------------------------------------ organizers

    @Transactional(readOnly = true)
    public List<HelpDtos.OpsHelpRequest> list(AuthUser user, UUID festivalId, HelpStatus status) {
        OpsScope scope = access.scope(user, festivalId);
        Instant since = Instant.now().minus(24, ChronoUnit.HOURS);
        List<HelpRequest> rows = requests.findForFestival(festivalId, status == null ? List.of(HelpStatus.values()) : List.of(status)).stream()
                .filter(h -> visible(scope, h))
                .filter(h -> h.getStatus() != HelpStatus.RESOLVED || h.getCreatedAt().isAfter(since))
                .sorted(Comparator.comparing((HelpRequest h) -> h.getStatus() == HelpStatus.RESOLVED)
                        .thenComparing(h -> -h.getPriority().ordinal())
                        .thenComparing(HelpRequest::getCreatedAt, Comparator.reverseOrder()))
                .limit(200).toList();
        List<UUID> requesters = rows.stream().map(HelpRequest::getRequesterId).distinct().toList();
        Map<UUID, String> names = names(requesters);
        Set<UUID> verified = tickets.verified(festivalId, requesters);
        return rows.stream().map(h -> toOps(h, names, verified)).toList();
    }

    @Transactional
    public HelpDtos.OpsHelpRequest assign(AuthUser user, UUID id, HelpDtos.AssignRequest req) {
        HelpRequest h = requireOps(user, id);
        if (h.getStatus() == HelpStatus.RESOLVED) throw ApiException.conflict("This request is already resolved");
        if (req.teamId() == null && req.memberId() == null) throw ApiException.badRequest("Choose a team or a staff member");
        String teamName;
        if (req.memberId() != null) {
            TeamMember m = dispatch.requireMember(req.memberId(), h.getFestivalId());
            if (!m.getUser().getId().equals(user.id()) && !user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
            dispatch.dispatch(m, null, h.getId(), user.id());
            h.setAssignee(m);
            h.setAssignedTeam(m.getTeam());
            teamName = m.getTeam().getName();
            if (!m.getUser().getId().equals(user.id())) {
                notifications.notify(m.getUser().getId(), NotificationKind.SYSTEM, "New help assignment",
                        h.getKind().label() + (h.getZoneId() != null ? " · " + zones.name(h.getFestivalId(), h.getZoneId()) : ""), "help", h.getId());
            }
        } else {
            if (!user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
            Team t = teams.findById(req.teamId()).filter(x -> x.getFestivalId().equals(h.getFestivalId()))
                    .orElseThrow(() -> ApiException.notFound("Team"));
            h.setAssignedTeam(t);
            teamName = t.getName();
        }
        boolean first = h.getStatus() == HelpStatus.RECEIVED;
        h.setStatus(HelpStatus.ASSIGNED);
        if (first) {
            notifications.notify(h.getRequesterId(), NotificationKind.HELP_UPDATE, "Help is on the way",
                    "The " + teamName + " team has been assigned to your request. Stay where you are if it is safe.", "help", h.getId());
        }
        audit.record(user.id(), "help.assign", "help_request", id, req.toString());
        return push(h);
    }

    @Transactional
    public HelpDtos.OpsHelpRequest resolve(AuthUser user, UUID id, String note) {
        HelpRequest h = requireOps(user, id);
        if (h.getStatus() == HelpStatus.RESOLVED) return push(h);
        h.setStatus(HelpStatus.RESOLVED);
        h.setResolvedAt(Instant.now());
        h.setResolutionNote(Text.truncate(Text.clean(note), 500));
        dispatch.completeAll(null, h.getId());
        notifications.notify(h.getRequesterId(), NotificationKind.HELP_UPDATE, "Help request resolved",
                h.getResolutionNote() != null ? h.getResolutionNote() : "Our team marked your request as resolved. Take care!", "help", h.getId());
        audit.record(user.id(), "help.resolve", "help_request", id, null);
        return push(h);
    }

    @Transactional
    public HelpDtos.OpsHelpRequest message(AuthUser user, UUID id, String message) {
        HelpRequest h = requireOps(user, id);
        String text = Text.clean(message);
        if (text == null) throw ApiException.badRequest("Message is required");
        notifications.notify(h.getRequesterId(), NotificationKind.HELP_UPDATE, "Message from the festival team", Text.truncate(text, 500), "help", h.getId());
        audit.record(user.id(), "help.message", "help_request", id, null);
        return push(h);
    }

    private HelpDtos.OpsHelpRequest push(HelpRequest h) {
        HelpDtos.OpsHelpRequest v = toOps(h, names(List.of(h.getRequesterId())), tickets.verified(h.getFestivalId(), List.of(h.getRequesterId())));
        realtime.toOps(h.getFestivalId(), "help.updated", v, audience(h));
        return v;
    }

    private HelpRequest requireOps(AuthUser user, UUID id) {
        HelpRequest h = requests.findDetailed(id).orElseThrow(() -> ApiException.notFound("Help request"));
        OpsScope scope = access.scopeOrNull(user, h.getFestivalId());
        if (scope == null || !visible(scope, h)) throw ApiException.notFound("Help request");
        return h;
    }

    /** The requested team, the team it was handed to, and the person assigned see a request. */
    public static boolean visible(OpsScope scope, HelpRequest h) {
        return scope.seesHelp(h.getRequestedTeam(), h.getAssignedTeam() == null ? null : h.getAssignedTeam().getKind(),
                h.getAssignee() == null ? null : h.getAssignee().getUser().getId());
    }

    public static Set<TeamKind> audience(HelpRequest h) {
        Set<TeamKind> out = EnumSet.noneOf(TeamKind.class);
        if (h.getRequestedTeam() != null) out.add(h.getRequestedTeam());
        if (h.getAssignedTeam() != null) out.add(h.getAssignedTeam().getKind());
        if (h.getAssignee() != null) out.add(h.getAssignee().getTeam().getKind());
        return out;
    }

    private HelpDtos.MyHelpRequest toMine(HelpRequest h) {
        return new HelpDtos.MyHelpRequest(h.getId(), h.getFestivalId(), h.getKind(), h.getKind().label(), h.getDescription(),
                h.getZoneId(), zones.name(h.getFestivalId(), h.getZoneId()), h.isLocationConsent(), h.getStatus(),
                h.getAssignedTeam() == null ? null : h.getAssignedTeam().getName(), h.getResolutionNote(), h.getCreatedAt(), h.getUpdatedAt(),
                h.getRequestedTeam());
    }

    /** Lets the requested team know straight away (staff phones get it in their inbox, live). */
    private void alertTeam(HelpRequest h, Zone zone) {
        String where = zone == null ? "" : " · " + zone.getName();
        String label = switch (h.getRequestedTeam()) {
            case MEDICAL -> "Medics needed";
            case SECURITY -> "Security needed";
            case OPERATIONS -> "Operations needed";
            default -> "Info team needed";
        };
        for (TeamMember m : members.findByFestival(h.getFestivalId())) {
            if (m.getTeam().getKind() != h.getRequestedTeam() || m.getStatus() == MemberStatus.OFF_DUTY) continue;
            notifications.notify(m.getUser().getId(), NotificationKind.SYSTEM, label + where,
                    h.getKind().label() + (h.getDescription() != null ? ": " + Text.truncate(h.getDescription(), 140) : ""), "help", h.getId());
        }
    }

    private HelpDtos.OpsHelpRequest toOps(HelpRequest h, Map<UUID, String> names, Set<UUID> verified) {
        return new HelpDtos.OpsHelpRequest(h.getId(), h.getFestivalId(), h.getKind(), h.getKind().label(), h.getDescription(),
                h.getZoneId(), zones.name(h.getFestivalId(), h.getZoneId()), h.isLocationConsent(), h.getLat(), h.getLng(),
                h.getStatus(), h.getPriority(), h.getAssignedTeam() == null ? null : h.getAssignedTeam().getId(),
                h.getAssignedTeam() == null ? null : h.getAssignedTeam().getName(), MemberRef.of(h.getAssignee()),
                names.getOrDefault(h.getRequesterId(), "Participant"), h.getResolutionNote(), h.isDemoData(),
                h.getCreatedAt(), h.getUpdatedAt(), h.getResolvedAt(), h.getRequestedTeam(), verified.contains(h.getRequesterId()));
    }

    private Map<UUID, String> names(Collection<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        return users.findAllById(ids).stream().collect(Collectors.toMap(User::getId, User::getDisplayName, (a, b) -> a));
    }
}
