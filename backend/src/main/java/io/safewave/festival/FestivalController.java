package io.safewave.festival;

import io.safewave.crowd.CrowdService;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/festivals")
public class FestivalController {
    private final FestivalService festivals;
    private final CrowdService crowd;

    public FestivalController(FestivalService festivals, CrowdService crowd) {
        this.festivals = festivals;
        this.crowd = crowd;
    }

    @GetMapping
    public List<FestivalDtos.FestivalSummary> list() {
        return festivals.list();
    }

    @GetMapping("/{id}")
    public FestivalDtos.FestivalDetail get(@PathVariable UUID id) {
        return FestivalDtos.FestivalDetail.of(festivals.require(id));
    }

    @GetMapping("/{id}/map")
    public FestivalDtos.MapBundle map(@PathVariable UUID id) {
        return festivals.map(id);
    }

    @GetMapping("/{id}/crowd")
    public List<CrowdService.ZoneCrowd> crowd(@PathVariable UUID id) {
        festivals.require(id);
        return crowd.current(id);
    }
}
