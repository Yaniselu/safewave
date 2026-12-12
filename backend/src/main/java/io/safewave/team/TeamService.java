package io.safewave.team;

import io.safewave.auth.AuthService;
import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class TeamService {
    private static final SecureRandom RANDOM = new SecureRandom();

    private final TeamRepository teams;
    private final TeamMemberRepository members;
    private final InterventionRepository interventions;
    private final DispatchService dispatch;
    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final AccessService access;
    private final RealtimePublisher realtime;
    private final AuditService audit;

    public TeamService(TeamRepository teams, TeamMemberRepository members, InterventionRepository interventions,
                       DispatchService dispatch, UserRepository users, PasswordEncoder encoder, AccessService access,
                       RealtimePublisher realtime, AuditService audit) {
        this.teams = teams;
        this.members = members;
        this.interventions = interventions;
        this.dispatch = dispatch;
        this.users = users;
        this.encoder = encoder;
        this.access = access;
        this.realtime = realtime;
        this.audit = audit;
    }

    public record MemberView(UUID id, UUID userId, String name, String email, String title, MemberStatus status, Role role,
                             int activeAssignments, boolean you) {}

    public record TeamView(UUID id, String name, TeamKind kind, List<MemberView> members) {}

    public record CreateTeamRequest(@NotBlank @Size(max = 80) String name, @NotNull TeamKind kind) {}

    public record AddMemberRequest(@NotBlank @Email @Size(max = 254) String email, @Size(max = 80) String displayName,
                                   @Size(max = 80) String title, Role role) {}

    public record AddMemberResult(MemberView member, String temporaryPassword) {}

    public record UpdateMemberRequest(MemberStatus status, @Size(max = 80) String title) {}

    public record AssignmentView(UUID id, InterventionStatus status, UUID reportId, UUID helpRequestId, Instant assignedAt) {}

    public record UpdateInterventionRequest(@NotNull InterventionStatus status) {}

    @Transactional(readOnly = true)
    public List<TeamView> list(AuthUser user, UUID festivalId) {
        access.requireOpsAccess(user, festivalId);
        boolean showEmail = user.atLeast(Role.MANAGER);
        Map<UUID, Integer> load = new HashMap<>();
        for (Intervention i : interventions.findActiveForFestival(festivalId, DispatchService.ACTIVE)) load.merge(i.getMember().getId(), 1, Integer::sum);
        Map<UUID, List<TeamMember>> byTeam = members.findByFestival(festivalId).stream()
                .collect(Collectors.groupingBy(m -> m.getTeam().getId(), LinkedHashMap::new, Collectors.toList()));
        return teams.findByFestivalIdOrderByName(festivalId).stream()
                .map(t -> new TeamView(t.getId(), t.getName(), t.getKind(), byTeam.getOrDefault(t.getId(), List.of()).stream()
                        .map(m -> view(m, load.getOrDefault(m.getId(), 0), showEmail, user)).toList()))
                .toList();
    }

    @Transactional
    public TeamView createTeam(AuthUser user, UUID festivalId, CreateTeamRequest req) {
        access.requireManager(user, festivalId);
        String name = Text.cleanLine(req.name());
        if (name == null) throw ApiException.badRequest("Team name is required");
        if (teams.findByFestivalIdOrderByName(festivalId).stream().anyMatch(t -> t.getName().equalsIgnoreCase(name))) {
            throw ApiException.conflict("A team with this name already exists");
        }
        Team t = new Team();
        t.setFestivalId(festivalId);
        t.setName(name);
        t.setKind(req.kind());
        teams.save(t);
        audit.record(user.id(), "team.create", "team", t.getId(), name);
        return new TeamView(t.getId(), t.getName(), t.getKind(), List.of());
    }

    @Transactional
    public AddMemberResult addMember(AuthUser user, UUID teamId, AddMemberRequest req) {
        Team team = teams.findById(teamId).orElseThrow(() -> ApiException.notFound("Team"));
        access.requireManager(user, team.getFestivalId());
        Role role = req.role() == null ? Role.STAFF : req.role();
        if (role == Role.PARTICIPANT || role == Role.ADMIN) throw ApiException.badRequest("Team members are Staff or Manager");
        if (role == Role.MANAGER && !user.isAdmin()) throw ApiException.forbidden();

        String email = AuthService.normalizeEmail(req.email());
        String temp = null;
        User u = users.findByEmail(email).orElse(null);
        if (u == null) {
            String name = Text.cleanLine(req.displayName());
            if (name == null) throw ApiException.badRequest("Name is required for a new account");
            temp = temporaryPassword();
            u = new User();
            u.setEmail(email);
            u.setDisplayName(name);
            u.setRole(role);
            u.setPasswordHash(encoder.encode(temp));
            u.setSelectedFestivalId(team.getFestivalId());
            users.save(u);
        } else if (!u.getRole().isOrganizer()) {
            throw ApiException.conflict("This email belongs to a participant account");
        }
        final User account = u;
        if (members.findByUserAndFestival(account.getId(), team.getFestivalId()).stream().anyMatch(m -> m.getTeam().getId().equals(teamId))) {
            throw ApiException.conflict("Already a member of this team");
        }
        TeamMember m = new TeamMember();
        m.setTeam(team);
        m.setUser(account);
        m.setTitle(Text.cleanLine(req.title()));
        members.save(m);
        audit.record(user.id(), "team.add_member", "team_member", m.getId(), email + " as " + role);
        MemberView v = view(m, 0, true, user);
        realtime.toOps(team.getFestivalId(), "team.updated", Map.of("teamId", teamId));
        return new AddMemberResult(v, temp);
    }

    @Transactional
    public MemberView updateMember(AuthUser user, UUID memberId, UpdateMemberRequest req) {
        TeamMember m = members.findWithTeamAndUserById(memberId).orElseThrow(() -> ApiException.notFound("Team member"));
        UUID festivalId = m.getTeam().getFestivalId();
        access.requireOpsAccess(user, festivalId);
        boolean self = m.getUser().getId().equals(user.id());
        if (!self && !user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
        if (req.title() != null) {
            if (!user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
            m.setTitle(Text.cleanLine(req.title()));
        }
        if (req.status() != null && req.status() != m.getStatus()) {
            if (req.status() == MemberStatus.OFF_DUTY) {
                for (Intervention i : interventions.findForUser(m.getUser().getId(), DispatchService.ACTIVE)) {
                    if (i.getMember().getId().equals(m.getId())) dispatch.close(i, InterventionStatus.CANCELLED);
                }
            }
            m.setStatus(req.status());
        }
        int load = (int) interventions.countByMemberIdAndStatusIn(m.getId(), DispatchService.ACTIVE);
        MemberView v = view(m, load, user.atLeast(Role.MANAGER), user);
        realtime.toOps(festivalId, "member.updated", v);
        return v;
    }

    @Transactional
    public void removeMember(AuthUser user, UUID memberId) {
        TeamMember m = members.findWithTeamAndUserById(memberId).orElseThrow(() -> ApiException.notFound("Team member"));
        access.requireManager(user, m.getTeam().getFestivalId());
        if (m.getUser().getId().equals(user.id())) throw ApiException.badRequest("You cannot remove yourself");
        for (Intervention i : interventions.findForUser(m.getUser().getId(), DispatchService.ACTIVE)) {
            if (i.getMember().getId().equals(m.getId())) dispatch.close(i, InterventionStatus.CANCELLED);
        }
        members.delete(m);
        audit.record(user.id(), "team.remove_member", "team_member", memberId, m.getUser().getEmail());
        realtime.toOps(m.getTeam().getFestivalId(), "team.updated", Map.of("teamId", m.getTeam().getId()));
    }

    @Transactional(readOnly = true)
    public List<AssignmentView> myAssignments(AuthUser user) {
        return interventions.findForUser(user.id(), DispatchService.ACTIVE).stream()
                .map(i -> new AssignmentView(i.getId(), i.getStatus(), i.getReportId(), i.getHelpRequestId(), i.getAssignedAt())).toList();
    }

    @Transactional
    public AssignmentView updateIntervention(AuthUser user, UUID id, UpdateInterventionRequest req) {
        Intervention i = interventions.findDetailed(id).orElseThrow(() -> ApiException.notFound("Assignment"));
        UUID festivalId = i.getMember().getTeam().getFestivalId();
        access.requireOpsAccess(user, festivalId);
        boolean self = i.getMember().getUser().getId().equals(user.id());
        if (!self && !user.atLeast(Role.MANAGER)) throw ApiException.forbidden();
        if (!DispatchService.ACTIVE.contains(i.getStatus())) throw ApiException.conflict("This assignment is already closed");
        if (req.status() == InterventionStatus.COMPLETED || req.status() == InterventionStatus.CANCELLED) dispatch.close(i, req.status());
        else i.setStatus(req.status());
        AssignmentView v = new AssignmentView(i.getId(), i.getStatus(), i.getReportId(), i.getHelpRequestId(), i.getAssignedAt());
        realtime.toOps(festivalId, "intervention.updated", v);
        return v;
    }

    private static MemberView view(TeamMember m, int load, boolean showEmail, AuthUser viewer) {
        return new MemberView(m.getId(), m.getUser().getId(), m.getUser().getDisplayName(), showEmail ? m.getUser().getEmail() : null,
                m.getTitle(), m.getStatus(), m.getUser().getRole(), load, m.getUser().getId().equals(viewer.id()));
    }

    /** 16 characters from an unambiguous alphabet, always meeting the password policy. */
    public static String temporaryPassword() {
        String upper = "ABCDEFGHJKLMNPQRSTUVWXYZ", lower = "abcdefghijkmnopqrstuvwxyz", digits = "23456789", symbols = "!@#$%*?";
        String all = upper + lower + digits + symbols;
        List<Character> chars = new ArrayList<>();
        chars.add(upper.charAt(RANDOM.nextInt(upper.length())));
        chars.add(lower.charAt(RANDOM.nextInt(lower.length())));
        chars.add(digits.charAt(RANDOM.nextInt(digits.length())));
        chars.add(symbols.charAt(RANDOM.nextInt(symbols.length())));
        while (chars.size() < 16) chars.add(all.charAt(RANDOM.nextInt(all.length())));
        Collections.shuffle(chars, RANDOM);
        StringBuilder sb = new StringBuilder();
        chars.forEach(sb::append);
        return sb.toString();
    }
}
