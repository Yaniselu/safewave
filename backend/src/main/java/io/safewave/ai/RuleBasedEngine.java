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
            case LOST_ITEM -> List.of("Point participants to the Lost & Found desk at the Help Desk by Gate B");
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
