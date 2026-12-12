package io.safewave.ai;

import io.safewave.crowd.CrowdForecastService;
import io.safewave.security.AuthUser;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/ops")
public class AiController {
    private final AiService ai;

    public AiController(AiService ai) { this.ai = ai; }

    @GetMapping("/ai/status")
    public AiDtos.Status status() { return ai.status(); }

    @GetMapping("/festivals/{festivalId}/ai/insights")
    public List<AiDtos.InsightView> insights(AuthUser user, @PathVariable UUID festivalId,
                                             @RequestParam(defaultValue = "false") boolean all) {
        return ai.listInsights(user, festivalId, all);
    }

    @PostMapping("/ai/insights/{id}/acknowledge")
    public AiDtos.InsightView acknowledge(AuthUser user, @PathVariable UUID id) {
        return ai.setInsightStatus(user, id, InsightStatus.ACKNOWLEDGED);
    }

    @PostMapping("/ai/insights/{id}/dismiss")
    public AiDtos.InsightView dismiss(AuthUser user, @PathVariable UUID id) {
        return ai.setInsightStatus(user, id, InsightStatus.DISMISSED);
    }

    @GetMapping("/festivals/{festivalId}/zones/{zoneId}/ai-summary")
    public AiDtos.Generated<AiModels.ZoneAssessment> zoneSummary(AuthUser user, @PathVariable UUID festivalId, @PathVariable UUID zoneId) {
        return ai.zoneSummary(user, festivalId, zoneId);
    }

    @PostMapping("/festivals/{festivalId}/ai/assistant")
    public AiDtos.Generated<AiModels.AssistantAnswer> ask(AuthUser user, @PathVariable UUID festivalId,
                                                          @Valid @RequestBody AiDtos.AssistantRequest req) {
        return ai.ask(user, festivalId, req.question());
    }

    @PostMapping("/festivals/{festivalId}/ai/alert-draft")
    public AiDtos.Generated<AiModels.AlertDraft> draft(AuthUser user, @PathVariable UUID festivalId,
                                                       @Valid @RequestBody AiDtos.AlertDraftRequest req) {
        return ai.draftAlert(user, festivalId, req.zoneId());
    }

    @GetMapping("/festivals/{festivalId}/ai/briefing")
    public AiDtos.Generated<AiModels.FestivalBriefing> briefing(AuthUser user, @PathVariable UUID festivalId) {
        return ai.briefing(user, festivalId);
    }

    @GetMapping("/festivals/{festivalId}/crowd/forecast")
    public List<CrowdForecastService.ZoneForecast> forecast(AuthUser user, @PathVariable UUID festivalId) {
        return ai.forecast(user, festivalId);
    }
}
