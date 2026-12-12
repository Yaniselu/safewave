package io.safewave.team;

import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/ops")
public class TeamController {
    private final TeamService service;

    private final StaffTaskService tasks;

    public TeamController(TeamService service, StaffTaskService tasks) {
        this.service = service;
        this.tasks = tasks;
    }

    /** Staff phone view: my active assignments with what, where and who. */
    @GetMapping("/me/tasks")
    public List<StaffTaskService.TaskView> myTasks(AuthUser user) { return tasks.mine(user); }

    @PostMapping("/me/tasks/{id}/resolve")
    public StaffTaskService.TaskView resolveTask(AuthUser user, @PathVariable UUID id, @Valid @RequestBody StaffTaskService.ResolveRequest req) {
        return tasks.resolve(user, id, req.note());
    }

    @GetMapping("/festivals/{festivalId}/teams")
    public List<TeamService.TeamView> list(AuthUser user, @PathVariable UUID festivalId) {
        return service.list(user, festivalId);
    }

    @PostMapping("/festivals/{festivalId}/teams")
    @ResponseStatus(HttpStatus.CREATED)
    public TeamService.TeamView create(AuthUser user, @PathVariable UUID festivalId, @Valid @RequestBody TeamService.CreateTeamRequest req) {
        return service.createTeam(user, festivalId, req);
    }

    @PostMapping("/teams/{teamId}/members")
    @ResponseStatus(HttpStatus.CREATED)
    public TeamService.AddMemberResult addMember(AuthUser user, @PathVariable UUID teamId, @Valid @RequestBody TeamService.AddMemberRequest req) {
        return service.addMember(user, teamId, req);
    }

    @PatchMapping("/members/{memberId}")
    public TeamService.MemberView update(AuthUser user, @PathVariable UUID memberId, @Valid @RequestBody TeamService.UpdateMemberRequest req) {
        return service.updateMember(user, memberId, req);
    }

    @DeleteMapping("/members/{memberId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(AuthUser user, @PathVariable UUID memberId) {
        service.removeMember(user, memberId);
    }

    @GetMapping("/me/assignments")
    public List<TeamService.AssignmentView> mine(AuthUser user) {
        return service.myAssignments(user);
    }

    @PatchMapping("/interventions/{id}")
    public TeamService.AssignmentView updateIntervention(AuthUser user, @PathVariable UUID id,
                                                         @Valid @RequestBody TeamService.UpdateInterventionRequest req) {
        return service.updateIntervention(user, id, req);
    }
}
