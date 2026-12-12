package io.safewave.team;

import io.safewave.common.ApiException;
import io.safewave.common.Priority;
import io.safewave.festival.ZoneDirectory;
import io.safewave.help.HelpRequest;
import io.safewave.help.HelpRequestRepository;
import io.safewave.help.HelpService;
import io.safewave.report.Report;
import io.safewave.report.ReportDtos;
import io.safewave.report.ReportRepository;
import io.safewave.report.ReportService;
import io.safewave.report.ReportStatus;
import io.safewave.security.AuthUser;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * The field view for staff on their phone: what they were sent to, where, and one tap to say
 * "on my way", "on site" or "resolved" (which also closes the report or help request).
 */
@Service
public class StaffTaskService {
    private final InterventionRepository interventions;
    private final ReportRepository reports;
    private final HelpRequestRepository help;
    private final ReportService reportService;
    private final HelpService helpService;
    private final ZoneDirectory zones;
    private final UserRepository users;

    public StaffTaskService(InterventionRepository interventions, ReportRepository reports, HelpRequestRepository help,
                            ReportService reportService, HelpService helpService, ZoneDirectory zones, UserRepository users) {
        this.interventions = interventions;
        this.reports = reports;
        this.help = help;
        this.reportService = reportService;
        this.helpService = helpService;
        this.zones = zones;
        this.users = users;
    }

    public record TaskView(UUID id, InterventionStatus status, Instant assignedAt, String type, UUID refId, String title,
                           String detail, String zoneName, Double lat, Double lng, Priority priority, String personName,
                           Instant createdAt, TeamKind requestedTeam) {}

    public record ResolveRequest(@Size(max = 500) String note) {}

    @Transactional(readOnly = true)
    public List<TaskView> mine(AuthUser user) {
        return interventions.findForUser(user.id(), DispatchService.ACTIVE).stream().map(this::view).toList();
    }

    /** Resolves the report / help request behind the assignment; that closes every assignment on it. */
    @Transactional
    public TaskView resolve(AuthUser user, UUID interventionId, String note) {
        Intervention i = interventions.findDetailed(interventionId).orElseThrow(() -> ApiException.notFound("Assignment"));
        if (!i.getMember().getUser().getId().equals(user.id())) throw ApiException.forbidden();
        if (!DispatchService.ACTIVE.contains(i.getStatus())) throw ApiException.conflict("This assignment is already closed");
        if (i.getReportId() != null) {
            if (note != null && !note.isBlank()) reportService.addNote(user, i.getReportId(), note);
            reportService.update(user, i.getReportId(), new ReportDtos.UpdateRequest(ReportStatus.RESOLVED, null));
        } else {
            helpService.resolve(user, i.getHelpRequestId(), note);
        }
        return view(interventions.findDetailed(interventionId).orElseThrow());
    }

    private TaskView view(Intervention i) {
        if (i.getReportId() != null) {
            Report r = reports.findById(i.getReportId()).orElse(null);
            if (r == null) return new TaskView(i.getId(), i.getStatus(), i.getAssignedAt(), "report", i.getReportId(), "Report", null, null, null, null, Priority.MEDIUM, null, i.getAssignedAt(), null);
            return new TaskView(i.getId(), i.getStatus(), i.getAssignedAt(), "report", r.getId(), r.getCategory().label(), r.getDescription(),
                    zones.name(r.getFestivalId(), r.getZoneId()), r.getLat(), r.getLng(), ReportService.effective(r), name(r.getReporterId()),
                    r.getCreatedAt(), null);
        }
        HelpRequest h = help.findById(i.getHelpRequestId()).orElse(null);
        if (h == null) return new TaskView(i.getId(), i.getStatus(), i.getAssignedAt(), "help", i.getHelpRequestId(), "Help request", null, null, null, null, Priority.HIGH, null, i.getAssignedAt(), null);
        return new TaskView(i.getId(), i.getStatus(), i.getAssignedAt(), "help", h.getId(), h.getKind().label(), h.getDescription(),
                zones.name(h.getFestivalId(), h.getZoneId()), h.isLocationConsent() ? h.getLat() : null, h.isLocationConsent() ? h.getLng() : null,
                h.getPriority(), name(h.getRequesterId()), h.getCreatedAt(), h.getRequestedTeam());
    }

    private String name(UUID userId) {
        return userId == null ? null : users.findById(userId).map(User::getDisplayName).orElse("Participant");
    }
}
