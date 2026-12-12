package io.safewave.report;

import io.safewave.common.Priority;
import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.UUID;

@RestController
public class ReportController {
    private final ReportService service;

    public ReportController(ReportService service) { this.service = service; }

    // ----- participant -----

    @PostMapping(path = "/api/festivals/{festivalId}/reports", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public ReportDtos.MyReport create(AuthUser user, @PathVariable UUID festivalId,
                                      @RequestParam ReportCategory category,
                                      @RequestParam(required = false) String description,
                                      @RequestParam(required = false) UUID zoneId,
                                      @RequestParam(required = false) Double lat,
                                      @RequestParam(required = false) Double lng,
                                      @RequestPart(required = false) MultipartFile photo) {
        return service.create(user, festivalId, category, description, zoneId, lat, lng, photo);
    }

    @GetMapping("/api/me/reports")
    public List<ReportDtos.MyReport> mine(AuthUser user) {
        return service.mine(user);
    }

    @GetMapping("/api/me/reports/{id}")
    public ReportDtos.MyReport mine(AuthUser user, @PathVariable UUID id) {
        return service.myReport(user, id);
    }

    // ----- organizers -----

    @GetMapping("/api/ops/festivals/{festivalId}/reports")
    public List<ReportDtos.OpsReport> list(AuthUser user, @PathVariable UUID festivalId,
                                           @RequestParam(required = false) ReportStatus status,
                                           @RequestParam(required = false) ReportCategory category,
                                           @RequestParam(required = false) UUID zoneId,
                                           @RequestParam(required = false) Priority minPriority,
                                           @RequestParam(required = false) String q,
                                           @RequestParam(required = false) Integer hours) {
        return service.list(user, festivalId, status, category, zoneId, minPriority, q, hours);
    }

    @GetMapping("/api/ops/reports/{id}")
    public ReportDtos.OpsReportDetail detail(AuthUser user, @PathVariable UUID id) {
        return service.detail(user, id);
    }

    @PatchMapping("/api/ops/reports/{id}")
    public ReportDtos.OpsReport update(AuthUser user, @PathVariable UUID id, @RequestBody ReportDtos.UpdateRequest req) {
        return service.update(user, id, req);
    }

    @PostMapping("/api/ops/reports/{id}/assign")
    public ReportDtos.OpsReport assign(AuthUser user, @PathVariable UUID id, @Valid @RequestBody ReportDtos.AssignRequest req) {
        return service.assign(user, id, req.memberId());
    }

    @PostMapping("/api/ops/reports/{id}/notes")
    public ReportDtos.OpsReport note(AuthUser user, @PathVariable UUID id, @Valid @RequestBody ReportDtos.MessageRequest req) {
        return service.addNote(user, id, req.message());
    }

    @PostMapping("/api/ops/reports/{id}/updates")
    public ReportDtos.OpsReport publicUpdate(AuthUser user, @PathVariable UUID id, @Valid @RequestBody ReportDtos.MessageRequest req) {
        return service.publishUpdate(user, id, req.message());
    }
}
