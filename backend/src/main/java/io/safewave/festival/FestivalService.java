package io.safewave.festival;

import io.safewave.safety.ClosureRepository;
import io.safewave.ai.AiInsightRepository;
import io.safewave.ai.InsightStatus;
import io.safewave.common.ApiException;
import io.safewave.crowd.CrowdService;
import io.safewave.report.ReportRepository;
import io.safewave.report.ReportStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
public class FestivalService {
    private final FestivalRepository festivals;
    private final ZoneRepository zones;
    private final VenueRepository venues;
    private final CrowdService crowd;
    private final ReportRepository reports;
    private final AiInsightRepository insights;
    private final ClosureRepository closures;

    public FestivalService(FestivalRepository festivals, ZoneRepository zones, VenueRepository venues, CrowdService crowd,
                           ReportRepository reports, AiInsightRepository insights, ClosureRepository closures) {
        this.festivals = festivals;
        this.zones = zones;
        this.venues = venues;
        this.crowd = crowd;
        this.reports = reports;
        this.insights = insights;
        this.closures = closures;
    }

    public Festival require(UUID id) {
        return festivals.findById(id).orElseThrow(() -> ApiException.notFound("Festival"));
    }

    public Zone requireZone(UUID festivalId, UUID zoneId) {
        Zone z = zones.findById(zoneId).orElseThrow(() -> ApiException.notFound("Zone"));
        if (!z.getFestivalId().equals(festivalId)) throw ApiException.notFound("Zone");
        return z;
    }

    @Transactional(readOnly = true)
    public List<FestivalDtos.FestivalSummary> list() {
        return festivals.findAll().stream()
                .sorted(Comparator.comparing(Festival::getStartsAt))
                .map(FestivalDtos.FestivalSummary::of).toList();
    }

    @Transactional(readOnly = true)
    public FestivalDtos.MapBundle map(UUID festivalId) {
        Festival f = require(festivalId);
        List<Zone> zs = zones.findByFestivalIdOrderBySortOrder(festivalId);
        Map<UUID, String> zoneNames = zs.stream().collect(Collectors.toMap(Zone::getId, Zone::getName));
        List<FestivalDtos.ClosureView> closed = closures.findByFestivalIdAndEndedAtIsNullOrderByCreatedAt(festivalId).stream()
                .map(c -> new FestivalDtos.ClosureView(c.getId(), c.getZoneId(), c.getZoneId() == null ? null : zoneNames.get(c.getZoneId()),
                        c.getPath(), c.getReason(), c.getCreatedAt())).toList();
        return new FestivalDtos.MapBundle(
                FestivalDtos.FestivalDetail.of(f),
                zs.stream().map(FestivalDtos.ZoneView::of).toList(),
                venues.findByFestivalId(festivalId).stream().map(FestivalDtos.VenueView::of).toList(),
                crowd.current(zs),
                attention(festivalId),
                closed);
    }

    @Transactional(readOnly = true)
    public List<FestivalDtos.ZoneAttention> attention(UUID festivalId) {
        Map<UUID, Long> active = new HashMap<>();
        for (Object[] row : reports.countActiveByZone(festivalId, List.of(ReportStatus.OPEN, ReportStatus.IN_PROGRESS))) {
            active.put((UUID) row[0], (Long) row[1]);
        }
        Set<UUID> flagged = insights.findTop50ByFestivalIdAndStatusInOrderByCreatedAtDesc(festivalId, List.of(InsightStatus.OPEN))
                .stream().map(i -> i.getZoneId()).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<UUID> all = new HashSet<>(active.keySet());
        all.addAll(flagged);
        return all.stream().map(z -> new FestivalDtos.ZoneAttention(z, active.getOrDefault(z, 0L).intValue(), flagged.contains(z))).toList();
    }
}
