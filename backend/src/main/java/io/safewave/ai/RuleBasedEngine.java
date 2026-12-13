package io.safewave.ai;

import io.safewave.alert.AlertPriority;
import io.safewave.common.Priority;
import io.safewave.report.ReportCategory;
import org.springframework.stereotype.Component;

import java.text.Normalizer;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Deterministic, explainable fallback engine. Runs when no Claude key is configured or Claude
 * is unavailable, so the platform keeps triaging. Understands English and Romanian keywords.
 */
@Component
public class RuleBasedEngine implements AiEngine {

    private static final Map<ReportCategory, List<String>> KEYWORDS = Map.of(
            ReportCategory.CROWDED_AREA, List.of("crowd", "crowded", "packed", "push", "pushing", "crush", "squeez", "overcrowd", "full", "cant move", "can't move",
                    "aglomer", "inghes", "imbulzeal", "imping", "plin", "nu se poate circula", "presiune"),
            ReportCategory.LONG_QUEUE, List.of("queue", "line", "wait", "waiting", "slow entry", "gate", "coada", "astept", "asteptam", "rand", "intrare lenta"),
            ReportCategory.LOST_ITEM, List.of("lost", "missing", "wallet", "phone", "keys", "bag", "backpack", "pierdut", "portofel", "telefon", "chei", "rucsac", "geanta"),
            ReportCategory.INFRASTRUCTURE, List.of("broken", "toilet", "leak", "light", "dark", "power", "barrier", "fence", "water refill", "no water", "trash", "spart", "defect",
                    "toaleta", "wc", "curent", "intuneric", "gard", "bariera", "gunoi", "fara apa"),
            ReportCategory.MEDICAL, List.of("faint", "fainted", "unconscious", "injur", "blood", "bleeding", "sick", "hurt", "medic", "ambulance", "seizure", "dizzy", "heat",
                    "lesin", "lesinat", "inconstient", "ranit", "sange", "rau", "ambulanta", "ameteala", "criza", "insolatie"),
            ReportCategory.OTHER, List.of());

    private static final List<String> CRITICAL = List.of("unconscious", "not breathing", "can't breathe", "cant breathe", "crush", "fire", "smoke", "stampede", "knife", "weapon",
            "inconstient", "nu respira", "foc", "fum", "busculada", "cutit", "arma");
    private static final List<String> VULNERABLE = List.of("child", "kid", "pregnant", "elderly", "wheelchair", "copil", "insarcinata", "batran", "scaun cu rotile");

    @Override public String name() { return "rule-based"; }

    @Override public boolean available() { return true; }

    @Override
    public AiModels.ReportAnalysis analyzeReport(AiModels.ReportInput r, List<AiModels.Candidate> candidates) {
        String text = normalize(r.description());
        Map<ReportCategory, List<String>> hits = new EnumMap<>(ReportCategory.class);
        KEYWORDS.forEach((cat, words) -> {
            List<String> found = words.stream().filter(text::contains).toList();
            if (!found.isEmpty()) hits.put(cat, found);
        });

        ReportCategory category = r.declaredCategory();
        double confidence;
        if (hits.isEmpty()) {
            confidence = text.isBlank() ? 0.6 : 0.55;
        } else {
            ReportCategory best = hits.entrySet().stream().max(Comparator.comparingInt(e -> e.getValue().size())).get().getKey();
            if (hits.containsKey(r.declaredCategory()) && hits.get(r.declaredCategory()).size() >= hits.get(best).size()) best = r.declaredCategory();
            // Medical signals outrank everything else.
            if (hits.containsKey(ReportCategory.MEDICAL)) best = ReportCategory.MEDICAL;
            category = best;
            confidence = best == r.declaredCategory() ? Math.min(0.95, 0.75 + 0.05 * hits.get(best).size()) : 0.68;
        }

        Priority priority = switch (category) {
            case MEDICAL -> Priority.HIGH;
            case CROWDED_AREA -> r.zoneDensityPct() >= 85 ? Priority.HIGH : Priority.MEDIUM;
            case INFRASTRUCTURE -> Priority.MEDIUM;
            case LONG_QUEUE -> r.zoneDensityPct() >= 75 ? Priority.MEDIUM : Priority.LOW;
            case LOST_ITEM, OTHER -> Priority.LOW;
        };
        List<String> critical = CRITICAL.stream().filter(text::contains).toList();
        List<String> vulnerable = VULNERABLE.stream().filter(text::contains).toList();
        if (!critical.isEmpty()) priority = Priority.CRITICAL;
        else if (!vulnerable.isEmpty()) priority = priority.max(Priority.HIGH);

        // Duplicate: same zone + same category + similar words, recent.
        String duplicateOf = "none";
        double bestScore = 0;
        Set<String> tokens = tokens(text);
        for (AiModels.Candidate c : candidates) {
            if (!Objects.equals(c.zoneName(), r.zoneName())) continue;
            double score = jaccard(tokens, tokens(normalize(c.description())));
            if (c.category() == category) score += 0.35;
            if (c.minutesAgo() <= 15) score += 0.1;
            if (score > bestScore && score >= 0.45) {
                bestScore = score;
                duplicateOf = c.ref();
            }
        }

        List<String> signals = new ArrayList<>();
        hits.getOrDefault(category, List.of()).stream().limit(3).forEach(signals::add);
        critical.stream().limit(1).forEach(signals::add);
        vulnerable.stream().limit(1).forEach(signals::add);

        StringBuilder why = new StringBuilder();
        if (hits.containsKey(category)) why.append("Keywords ").append(quote(hits.get(category))).append(" point to ").append(category.label().toLowerCase()).append(". ");
        else why.append("No strong keywords; kept the participant's category. ");
        if (!critical.isEmpty()) why.append("Possible danger to life (").append(critical.get(0)).append("). ");
        if (category == ReportCategory.CROWDED_AREA) why.append("Zone density estimate ").append(r.zoneDensityPct()).append("%. ");
        if (!"none".equals(duplicateOf)) why.append("Same zone and issue as ").append(duplicateOf).append(".");
        return new AiModels.ReportAnalysis(category, priority, round2(confidence), duplicateOf, why.toString().trim(), signals);
    }

    @Override
    public AiModels.ZoneAssessment assessZone(AiModels.ZoneContext z) {
        long active = z.recentReports().stream().filter(r -> !r.status().equals("RESOLVED") && !r.status().equals("DISMISSED")).count();
        Map<ReportCategory, Long> byCat = z.recentReports().stream().collect(Collectors.groupingBy(AiModels.ZoneReport::category, Collectors.counting()));
        ReportCategory top = byCat.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(ReportCategory.OTHER);
        boolean critical = z.recentReports().stream().anyMatch(r -> r.priority() == Priority.CRITICAL);
        Priority severity = critical ? Priority.CRITICAL
                : (z.densityPct() >= 85 || active >= 4) ? Priority.HIGH
                : (z.densityPct() >= 70 || active >= 2) ? Priority.MEDIUM : Priority.LOW;

        String title = active >= 2
                ? "%s: %d similar %s reports".formatted(z.zoneName(), byCat.getOrDefault(top, 0L), top.label().toLowerCase())
                : "%s: elevated crowd level".formatted(z.zoneName());
        String summary = "%d reports in the last 30 minutes, mostly %s. Estimated density is %d%% (%s over 5 min)."
                .formatted(z.recentReports().size(), top.label().toLowerCase(), z.densityPct(), z.trend() >= 0 ? "+" + z.trend() : String.valueOf(z.trend()));
        List<String> recs = new ArrayList<>(switch (top) {
            case CROWDED_AREA -> List.of("Send a steward to check crowd flow at the reported spot",
                    "Consider redirecting arrivals through a less busy entrance",
                    "Consider publishing an alert suggesting nearby alternative areas");
            case LONG_QUEUE -> List.of("Check staffing at the affected gate or bar", "Consider opening an extra lane",
                    "Inform participants about the faster alternative");
            case MEDICAL -> List.of("Confirm a medical team is assigned", "Keep an access lane clear for responders");
            case INFRASTRUCTURE -> List.of("Assign the operations team to inspect the issue", "Mark the area if it is unsafe");
            case LOST_ITEM -> List.of("Point participants to the Lost & Found desk next to Gate B");
            case OTHER -> List.of("Review the reports and decide whether follow-up is needed");
        });
        List<String> basedOn = new ArrayList<>();
        basedOn.add("density %d%% (simulated sensor), %+d pts in 5 min".formatted(z.densityPct(), z.trend()));
        basedOn.add("%d active reports in the last 30 min".formatted(active));
        if (z.openHelpRequests() > 0) basedOn.add(z.openHelpRequests() + " open help requests in zone");
        return new AiModels.ZoneAssessment(severity, title, summary, recs, basedOn);
    }

    @Override
    public AiModels.AssistantAnswer answer(String question, OpsSnapshot s) {
        String q = normalize(question);
        List<String> basedOn = new ArrayList<>();
        String answer;
        Optional<OpsSnapshot.ZoneState> mentioned = s.zones().stream().filter(z -> q.contains(normalize(z.name()).split(" ")[0])).findFirst();
        if (q.contains("summar") && mentioned.isPresent()) {
            OpsSnapshot.ZoneState z = mentioned.get();
            long recent = s.recentReports().stream().filter(r -> r.zone().equals(z.name())).count();
            answer = "%s is at an estimated %d%% (%s), %s over the last 5 minutes. It has %d active reports and %d open help requests%s. %d of the latest reports come from this zone."
                    .formatted(z.name(), z.densityPct(), z.level().toLowerCase(), z.trend() >= 0 ? "up " + z.trend() + " pts" : "down " + (-z.trend()) + " pts",
                            z.activeReports(), z.openHelpRequests(), z.flagged() ? " and an open AI attention flag" : "", recent);
            basedOn.add(z.name() + " live zone state");
        } else if (q.contains("unresolved") || q.contains("open") || q.contains("how many") || q.contains("cate") || q.contains("nerezolv")) {
            var c = s.counts();
            answer = "There are %d unresolved reports (%d open, %d in progress) and %d active help requests. %d reports have been resolved so far%s."
                    .formatted(c.openReports() + c.inProgressReports(), c.openReports(), c.inProgressReports(), c.activeHelpRequests(), c.resolvedReports(),
                            c.avgResolutionMinutes() != null ? ", in " + c.avgResolutionMinutes() + " minutes on average" : "");
            basedOn.add("report and help request counters");
        } else if (q.contains("frequent") || q.contains("common") || q.contains("most") || q.contains("top") || q.contains("frecvent")) {
            answer = s.topCategories().isEmpty() ? "No reports yet." : "Most reported issues: " + s.topCategories().stream().limit(3)
                    .map(c -> c.category().toLowerCase().replace('_', ' ') + " (" + c.count() + ")").collect(Collectors.joining(", ")) + ".";
            basedOn.add("reports grouped by category");
        } else {
            List<OpsSnapshot.ZoneState> attention = attentionZones(s);
            answer = attention.isEmpty() ? "No zone needs special attention right now. All zones are below 70% estimated density with no flagged clusters."
                    : "Zones needing attention: " + attention.stream().map(z -> "%s (%d%%%s%s)".formatted(z.name(), z.densityPct(),
                    z.activeReports() > 0 ? ", " + z.activeReports() + " active reports" : "", z.flagged() ? ", AI flag" : "")).collect(Collectors.joining("; ")) + ".";
            basedOn.add("zone density (simulated sensors), active reports and AI flags");
        }
        return new AiModels.AssistantAnswer(answer, basedOn, List.of());
    }

    @Override
    public AiModels.AlertDraft draftAlert(AiModels.ZoneContext z) {
        boolean packed = z.densityPct() >= 80;
        return new AiModels.AlertDraft(
                packed ? z.zoneName() + " is very busy" : "Update: " + z.zoneName(),
                packed ? "The %s area is very crowded right now. For more space, try another stage or the Chill Garden, and use the less busy gate for a faster entry. Staff are on site to help.".formatted(z.zoneName())
                        : "Our team is checking a reported issue around %s. Thanks for your patience, and follow staff directions on site.".formatted(z.zoneName()),
                packed ? AlertPriority.WARNING : AlertPriority.INFO);
    }

    @Override
    public AiModels.FestivalDebrief debrief(DebriefData d) {
        List<AiModels.DebriefFinding> good = new ArrayList<>();
        List<AiModels.DebriefFinding> bad = new ArrayList<>();
        List<AiModels.DebriefRecommendation> recs = new ArrayList<>();
        List<String> add = new ArrayList<>();
        List<String> caveats = new ArrayList<>();
        DebriefData.Reports r = d.reports();
        DebriefData.Help h = d.help();

        // ---- reports and resolution
        long closed = r.resolved() + r.dismissed();
        if (r.total() > 0) {
            int pct = (int) Math.round(100.0 * closed / r.total());
            AiModels.DebriefFinding f = new AiModels.DebriefFinding(pct + "% of reports were closed",
                    "%d of %d participant reports were resolved or reviewed%s; %d were still open at the time of this review."
                            .formatted(closed, r.total(), r.avgResolutionMin() != null ? ", in " + r.avgResolutionMin() + " min on average" : "", r.stillOpen()));
            (pct >= 80 ? good : bad).add(f);
        }
        if (r.duplicatesMerged() > 0) {
            good.add(new AiModels.DebriefFinding("Duplicate reports merged automatically",
                    r.duplicatesMerged() + (r.duplicatesMerged() == 1 ? " duplicate report was" : " duplicate reports were") + " grouped with an existing one, so teams handled each issue once."));
        }
        r.resolutionByCategory().stream().filter(c -> c.avgMinutes() != null && c.resolved() >= 2)
                .max(Comparator.comparingLong(DebriefData.CategoryTime::avgMinutes)).ifPresent(c -> {
                    if (c.avgMinutes() >= 20) {
                        bad.add(new AiModels.DebriefFinding("Slowest to resolve: " + label(c.category()),
                                "%s reports took %d min on average to close (%d resolved).".formatted(label(c.category()), c.avgMinutes(), c.resolved())));
                        recs.add(rec("Speed up " + label(c.category()).toLowerCase(Locale.ROOT) + " handling",
                                "It was the slowest category (" + c.avgMinutes() + " min average). Give it a named owner per shift and a target time.",
                                areaOf(c.category()), "MEDIUM", "LOW"));
                    }
                });

        // ---- zones
        List<DebriefData.ZoneStat> hot = d.zones().stream().filter(z -> z.reports() + z.helpRequests() > 0)
                .sorted(Comparator.comparingLong((DebriefData.ZoneStat z) -> z.reports() + 2 * z.helpRequests()).reversed()).toList();
        List<AiModels.DebriefNote> zoneNotes = new ArrayList<>();
        for (DebriefData.ZoneStat z : hot.stream().limit(5).toList()) {
            List<String> parts = new ArrayList<>();
            if (z.crowding() > 0) parts.add(z.crowding() + " crowding");
            if (z.queues() > 0) parts.add(z.queues() + " queue");
            if (z.medical() > 0) parts.add(z.medical() + " medical");
            if (z.infrastructure() > 0) parts.add(z.infrastructure() + " infrastructure");
            long shown = z.crowding() + z.queues() + z.medical() + z.infrastructure();
            String what = parts.isEmpty() ? plural(z.reports(), "report") : String.join(", ", parts) + (shown == 1 ? " report" : " reports");
            String fix = z.crowding() >= 2 || z.peakDensityPct() >= 85 ? "Widen the entry/exit paths and add a second way out."
                    : z.queues() >= 2 ? "Add serving points or a second queue lane."
                    : z.medical() >= 2 ? "Place a first-aid point closer to this area."
                    : z.infrastructure() >= 2 ? "Plan more facilities and a technician on call here."
                    : "Keep the current set-up and monitor it.";
            zoneNotes.add(new AiModels.DebriefNote(z.zone(), "%s, %s, peak density %d%%. %s".formatted(what, plural(z.helpRequests(), "help request"), z.peakDensityPct(), fix)));
        }
        if (!hot.isEmpty()) {
            DebriefData.ZoneStat top = hot.getFirst();
            bad.add(new AiModels.DebriefFinding("Hotspot: " + top.zone(),
                    "%s had the most activity: %s and %s (peak density %d%%).".formatted(top.zone(), plural(top.reports(), "report"), plural(top.helpRequests(), "help request"), top.peakDensityPct())));
        }
        d.zones().stream().filter(z -> z.peakDensityPct() >= 90).sorted(Comparator.comparingInt(DebriefData.ZoneStat::peakDensityPct).reversed()).limit(2).forEach(z ->
                recs.add(rec("Reduce peak crowding at " + z.zone(),
                        "Density peaked at " + z.peakDensityPct() + "% of capacity (" + z.capacity() + " people). Add space, a one-way flow or stagger the line-up around it.",
                        "Crowd flow", "HIGH", "MEDIUM")));
        d.zones().stream().filter(z -> z.queues() >= 2).max(Comparator.comparingLong(DebriefData.ZoneStat::queues)).ifPresent(z ->
                recs.add(rec("More serving points at " + z.zone(), z.queues() + " long-queue reports came from " + z.zone() + ".", "Queues", "MEDIUM", "MEDIUM")));
        d.zones().stream().filter(z -> z.medical() >= 2).max(Comparator.comparingLong(DebriefData.ZoneStat::medical)).ifPresent(z ->
                recs.add(rec("First-aid point near " + z.zone(), z.medical() + " medical reports came from " + z.zone() + ".", "Medical", "HIGH", "LOW")));
        d.zones().stream().filter(z -> z.infrastructure() >= 2).max(Comparator.comparingLong(DebriefData.ZoneStat::infrastructure)).ifPresent(z ->
                recs.add(rec("More toilets, water and lighting at " + z.zone(), z.infrastructure() + " infrastructure reports came from " + z.zone() + ".", "Infrastructure", "MEDIUM", "MEDIUM")));

        // ---- peak hours
        d.hours().stream().max(Comparator.comparingLong(x -> x.reports() + x.help())).filter(x -> x.reports() + x.help() >= 3).ifPresent(x -> {
            bad.add(new AiModels.DebriefFinding("Busiest hour: " + x.hour(), "%d reports and %d help requests arrived in that hour.".formatted(x.reports(), x.help())));
            recs.add(rec("Schedule extra staff around " + x.hour(), "It was the busiest hour of the festival. Plan the shift change outside it and add field staff.", "Staffing", "MEDIUM", "LOW"));
        });

        // ---- help
        if (h.total() > 0) {
            String t = "%d help requests, %d resolved%s.".formatted(h.total(), h.resolved(), h.avgResolutionMin() != null ? ", " + h.avgResolutionMin() + " min to resolve on average" : "");
            if (h.slowerThan10Min() > 0) {
                bad.add(new AiModels.DebriefFinding("Some help requests waited too long", t + " " + h.slowerThan10Min() + " took longer than 10 minutes."));
                recs.add(rec("Faster help response", h.slowerThan10Min() + " help requests took over 10 minutes. Add roaming responders in the busiest zones and a dispatcher per shift.", "Safety", "HIGH", "MEDIUM"));
            } else {
                good.add(new AiModels.DebriefFinding("Help requests were answered quickly", t));
            }
        }

        // ---- lost & found
        DebriefData.LostFound lf = d.lostFound();
        if (lf.lost() > 0) {
            int rate = (int) Math.round(100.0 * lf.reunited() / lf.lost());
            AiModels.DebriefFinding f = new AiModels.DebriefFinding(rate + "% of lost items were reunited",
                    "%d lost and %d found items were reported; %d were matched with their owner.".formatted(lf.lost(), lf.found(), lf.reunited()));
            if (rate >= 50) good.add(f);
            else {
                bad.add(f);
                recs.add(rec("Improve lost & found", "Only " + rate + "% of lost items were reunited. Add a second desk near the busiest stage and ask finders to hand items in through the app.",
                        "Lost & found", "MEDIUM", "LOW"));
            }
            if (!lf.commonItems().isEmpty()) add.add("Phone-charging lockers or leashes: most lost items were " + String.join(", ", lf.commonItems().stream().limit(3).toList()) + ".");
        }

        // ---- feedback
        DebriefData.Feedback fb = d.feedback();
        if (fb.responses() > 0 && fb.avgRating() != null) {
            AiModels.DebriefFinding f = new AiModels.DebriefFinding("Participants rated the festival " + fb.avgRating() + "/5",
                    "%d participants left feedback%s.".formatted(fb.responses(), fb.avgSafetyRating() != null ? "; feeling of safety " + fb.avgSafetyRating() + "/5" : ""));
            (fb.avgRating() >= 4 ? good : bad).add(f);
            if (fb.avgSafetyRating() != null && fb.avgSafetyRating() < 4) {
                recs.add(rec("Make safety more visible", "Participants rated safety " + fb.avgSafetyRating() + "/5. More visible staff, lighting and signage help.", "Safety", "HIGH", "MEDIUM"));
            }
        } else {
            caveats.add("No participant feedback yet: ask participants to rate the festival in the app at the end.");
        }

        // ---- safety actions
        DebriefData.Safety sf = d.safety();
        if (sf.closures() > 0) {
            bad.add(new AiModels.DebriefFinding(sf.closures() + " area or walkway closures", "Reasons: " + String.join("; ", sf.closureReasons().stream().limit(4).toList()) + "."));
        }
        if (sf.evacuations() > 0) bad.add(new AiModels.DebriefFinding("Evacuation mode was used " + sf.evacuations() + " time(s)", "Review the timeline and the routes participants were sent on."));
        if (sf.alerts() > 0) good.add(new AiModels.DebriefFinding(sf.alerts() + " alerts kept participants informed", sf.criticalAlerts() + " of them were critical."));

        // ---- teams
        List<AiModels.DebriefNote> teamNotes = new ArrayList<>();
        double avgLoad = d.teams().stream().filter(t -> t.members() > 0).mapToDouble(t -> (double) t.assignmentsCompleted() / t.members()).average().orElse(0);
        for (DebriefData.TeamStat t : d.teams()) {
            double per = t.members() == 0 ? 0 : (double) t.assignmentsCompleted() / t.members();
            String note = plural(t.members(), "member") + ", " + plural(t.assignmentsCompleted(), "assignment") + " completed"
                    + (avgLoad > 0 && per > avgLoad * 1.5 ? ": the busiest team per person. Add staff next year." : avgLoad > 0 && per < avgLoad * 0.5 && t.members() > 1 ? ": light workload. Some staff could cover other teams at peak times." : ".");
            teamNotes.add(new AiModels.DebriefNote(t.team(), note));
        }

        // ---- standard additions
        add.add("A live queue-time display for food and bars, fed by the app's reports.");
        add.add("A shared, scheduled staffing plan per hour based on this year's peak hours.");
        if (d.crowdSimulated()) caveats.add("Crowd density values come from a simulated sensor feed in this demo, so peaks are estimates.");
        if (!d.festivalEnded()) caveats.add("The festival had not ended when this review was generated, so the numbers are partial.");
        if (r.total() < 10) caveats.add("Few reports were recorded, so trends may not be representative.");

        if (recs.isEmpty()) recs.add(rec("Keep the current set-up", "No zone, category or team stood out in the data.", "Experience", "LOW", "LOW"));
        if (good.isEmpty()) good.add(new AiModels.DebriefFinding("No major incidents recorded", "The platform recorded no serious incidents."));
        String headline = bad.size() <= 2 ? d.festival() + " ran smoothly overall, with a few clear things to improve."
                : d.festival() + " ran with several pressure points that are worth fixing for next year.";
        String summary = "%d participant reports, %d help requests and %d lost & found items were handled%s. %s%s".formatted(
                r.total(), h.total(), lf.lost() + lf.found(),
                hot.isEmpty() ? "" : "; " + hot.getFirst().zone() + " was the busiest zone",
                fb.avgRating() != null ? "Participants rated it " + fb.avgRating() + "/5. " : "",
                recs.size() + " recommendations follow, most impactful first.");
        recs.sort(Comparator.comparingInt(x -> switch (x.impact()) { case "HIGH" -> 0; case "MEDIUM" -> 1; default -> 2; }));
        return new AiModels.FestivalDebrief(headline, summary, good.stream().limit(6).toList(), bad.stream().limit(8).toList(),
                recs.stream().limit(10).toList(), zoneNotes, teamNotes, add, caveats);
    }

    private static String plural(long n, String word) { return n + " " + word + (n == 1 ? "" : "s"); }

    private static AiModels.DebriefRecommendation rec(String title, String why, String area, String impact, String effort) {
        return new AiModels.DebriefRecommendation(title, why, area, impact, effort);
    }

    private static String label(String category) {
        try {
            return ReportCategory.valueOf(category).label();
        } catch (IllegalArgumentException e) {
            return category;
        }
    }

    private static String areaOf(String category) {
        return switch (category) {
            case "MEDICAL" -> "Medical";
            case "CROWDED_AREA" -> "Crowd flow";
            case "LONG_QUEUE" -> "Queues";
            case "INFRASTRUCTURE" -> "Infrastructure";
            case "LOST_ITEM" -> "Lost & found";
            default -> "Experience";
        };
    }

    @Override
    public AiModels.FestivalBriefing briefing(OpsSnapshot s) {
        List<OpsSnapshot.ZoneState> attention = attentionZones(s);
        var c = s.counts();
        List<String> highlights = new ArrayList<>();
        highlights.add("%d unresolved reports, %d active help requests".formatted(c.openReports() + c.inProgressReports(), c.activeHelpRequests()));
        s.topCategories().stream().findFirst().ifPresent(t -> highlights.add("Most reported: " + t.category().toLowerCase().replace('_', ' ') + " (" + t.count() + ")"));
        s.zones().stream().max(Comparator.comparingInt(OpsSnapshot.ZoneState::densityPct))
                .ifPresent(z -> highlights.add("Busiest zone: %s at %d%%".formatted(z.name(), z.densityPct())));
        if (c.avgResolutionMinutes() != null) highlights.add("Average resolution time: " + c.avgResolutionMinutes() + " min");
        String headline = attention.isEmpty() ? "Operations are calm across the site." : attention.size() + " zone(s) need attention, led by " + attention.get(0).name() + ".";
        return new AiModels.FestivalBriefing(headline, highlights, attention.stream().map(OpsSnapshot.ZoneState::name).toList(),
                List.of("zone states", "report counters", "category breakdown"));
    }

    private static List<OpsSnapshot.ZoneState> attentionZones(OpsSnapshot s) {
        return s.zones().stream()
                .filter(z -> z.flagged() || z.densityPct() >= 75 || z.activeReports() >= 3)
                .sorted(Comparator.comparingInt((OpsSnapshot.ZoneState z) -> (z.flagged() ? 100 : 0) + z.densityPct() + z.activeReports() * 5).reversed())
                .toList();
    }

    static String normalize(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s.toLowerCase(Locale.ROOT), Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return n.replace('’', '\'');
    }

    private static Set<String> tokens(String s) {
        return Arrays.stream(s.split("[^a-z0-9]+")).filter(t -> t.length() > 2).collect(Collectors.toSet());
    }

    private static double jaccard(Set<String> a, Set<String> b) {
        if (a.isEmpty() || b.isEmpty()) return 0;
        Set<String> inter = new HashSet<>(a);
        inter.retainAll(b);
        Set<String> union = new HashSet<>(a);
        union.addAll(b);
        return (double) inter.size() / union.size();
    }

    private static String quote(List<String> words) {
        return words.stream().limit(3).map(w -> "'" + w + "'").collect(Collectors.joining(", "));
    }

    private static double round2(double v) { return Math.round(v * 100) / 100.0; }
}
