package io.safewave.lostfound;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.FestivalService;
import io.safewave.festival.ZoneDirectory;
import io.safewave.files.ImageService;
import io.safewave.notification.NotificationKind;
import io.safewave.notification.NotificationService;
import io.safewave.realtime.RealtimePublisher;
import io.safewave.security.AccessService;
import io.safewave.security.OpsScope;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.text.Normalizer;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/** Lost & Found with explainable match suggestions (shared words, colour, zone, time). */
@Service
public class LostFoundService {
    private static final Set<String> STOP = Set.of("the", "and", "with", "lost", "found", "near", "my", "una", "unei", "cu", "si", "din", "langa", "meu", "mea");

    private final LostFoundRepository items;
    private final FestivalService festivals;
    private final ZoneDirectory zones;
    private final ImageService images;
    private final AccessService access;
    private final NotificationService notifications;
    private final RealtimePublisher realtime;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final UserRepository users;

    public LostFoundService(LostFoundRepository items, FestivalService festivals, ZoneDirectory zones, ImageService images,
                            AccessService access, NotificationService notifications, RealtimePublisher realtime,
                            RateLimiter limiter, AuditService audit, UserRepository users) {
        this.users = users;
        this.items = items;
        this.festivals = festivals;
        this.zones = zones;
        this.images = images;
        this.access = access;
        this.notifications = notifications;
        this.realtime = realtime;
        this.limiter = limiter;
        this.audit = audit;
    }

    public record ItemView(UUID id, LostFoundKind kind, String title, String description, UUID zoneId, String zoneName,
                           String photoUrl, LostFoundStatus status, UUID matchedItemId, Instant createdAt,
                           /** Only filled for staff (Control); never sent to other participants. */ String reporterName) {}

    public record MatchSuggestion(UUID lostId, UUID foundId, int score, List<String> reasons) {}

    public record OpsView(List<ItemView> items, List<MatchSuggestion> suggestions) {}

    @Transactional
    public ItemView create(AuthUser user, UUID festivalId, LostFoundKind kind, String rawTitle, String rawDescription,
                           UUID zoneId, MultipartFile photo) {
        limiter.require("lostfound:" + user.id(), 5, 5);
        festivals.require(festivalId);
        if (kind == null) throw ApiException.badRequest("Choose lost or found");
        String title = Text.cleanLine(rawTitle);
        if (title == null || title.length() > 120) throw ApiException.badRequest("Give the item a short name (max 120 characters)");
        String description = Text.clean(rawDescription);
        if (description != null && description.length() > 1000) throw ApiException.badRequest("Description is limited to 1000 characters");
        if (zoneId != null) zones.find(festivalId, zoneId).orElseThrow(() -> ApiException.badRequest("Unknown zone"));
        LostFoundItem i = new LostFoundItem();
        i.setFestivalId(festivalId);
        i.setReporterId(user.id());
        i.setKind(kind);
        i.setTitle(title);
        i.setDescription(description);
        i.setZoneId(zoneId);
        if (photo != null && !photo.isEmpty()) i.setPhotoFileId(images.store(photo, user.id()).getId());
        items.save(i);
        ItemView v = view(i);
        realtime.toOps(festivalId, "lostfound.created", withReporter(v, user.name()), OpsScope.LOST_FOUND_TEAMS);
        return v;
    }

    @Transactional(readOnly = true)
    public List<ItemView> mine(AuthUser user) {
        return items.findTop50ByReporterIdOrderByCreatedAtDesc(user.id()).stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public OpsView opsList(AuthUser user, UUID festivalId) {
        requireLostFound(user, festivalId);
        List<LostFoundItem> all = items.findTop300ByFestivalIdOrderByCreatedAtDesc(festivalId);
        List<LostFoundItem> lost = all.stream().filter(i -> i.getKind() == LostFoundKind.LOST && i.getStatus() == LostFoundStatus.OPEN).toList();
        List<LostFoundItem> found = all.stream().filter(i -> i.getKind() == LostFoundKind.FOUND && i.getStatus() == LostFoundStatus.OPEN).toList();
        List<MatchSuggestion> suggestions = new ArrayList<>();
        for (LostFoundItem l : lost) {
            Set<String> lt = tokens(l);
            for (LostFoundItem f : found) {
                Set<String> shared = new TreeSet<>(lt);
                shared.retainAll(tokens(f));
                if (shared.isEmpty()) continue;
                List<String> reasons = new ArrayList<>();
                reasons.add("Shared words: " + String.join(", ", shared.stream().limit(4).toList()));
                int score = Math.min(70, shared.size() * 22);
                if (l.getZoneId() != null && l.getZoneId().equals(f.getZoneId())) {
                    score += 20;
                    reasons.add("Same zone");
                }
                if (!f.getCreatedAt().isBefore(l.getCreatedAt().minusSeconds(3600))) {
                    score += 10;
                    reasons.add("Found after it was reported lost");
                }
                if (score >= 40) suggestions.add(new MatchSuggestion(l.getId(), f.getId(), Math.min(score, 99), reasons));
            }
        }
        suggestions.sort(Comparator.comparingInt(MatchSuggestion::score).reversed());
        Map<UUID, String> names = users.findAllById(all.stream().map(LostFoundItem::getReporterId).filter(Objects::nonNull).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(User::getId, User::getDisplayName, (a, b) -> a));
        return new OpsView(all.stream().map(i -> withReporter(view(i), names.get(i.getReporterId()))).toList(), suggestions.stream().limit(20).toList());
    }

    @Transactional
    public void match(AuthUser user, UUID lostId, UUID foundId) {
        LostFoundItem l = items.findById(lostId).orElseThrow(() -> ApiException.notFound("Item"));
        LostFoundItem f = items.findById(foundId).orElseThrow(() -> ApiException.notFound("Item"));
        requireLostFound(user, l.getFestivalId());
        if (!l.getFestivalId().equals(f.getFestivalId()) || l.getKind() != LostFoundKind.LOST || f.getKind() != LostFoundKind.FOUND) {
            throw ApiException.badRequest("Match a lost item with a found item from the same festival");
        }
        if (l.getStatus() != LostFoundStatus.OPEN || f.getStatus() != LostFoundStatus.OPEN) throw ApiException.conflict("One of the items is no longer open");
        l.setStatus(LostFoundStatus.MATCHED);
        f.setStatus(LostFoundStatus.MATCHED);
        l.setMatchedItemId(f.getId());
        f.setMatchedItemId(l.getId());
        notifications.notify(l.getReporterId(), NotificationKind.SYSTEM, "We may have found your " + Text.truncate(l.getTitle(), 40),
                "An item matching your report was handed in. Pick it up at the Lost & Found desk (next to Gate B). Bring an ID.", "lostfound", l.getId());
        notifications.notify(f.getReporterId(), NotificationKind.SYSTEM, "Thank you!",
                "The owner of the " + Text.truncate(f.getTitle(), 40) + " you found has been notified.", "lostfound", f.getId());
        audit.record(user.id(), "lostfound.match", "lost_found_item", l.getId(), "found=" + f.getId());
        realtime.toOps(l.getFestivalId(), "lostfound.updated", Map.of("ids", List.of(l.getId(), f.getId())), OpsScope.LOST_FOUND_TEAMS);
    }

    @Transactional
    public ItemView setStatus(AuthUser user, UUID id, LostFoundStatus status) {
        LostFoundItem i = items.findById(id).orElseThrow(() -> ApiException.notFound("Item"));
        requireLostFound(user, i.getFestivalId());
        i.setStatus(status);
        realtime.toOps(i.getFestivalId(), "lostfound.updated", Map.of("ids", List.of(i.getId())), OpsScope.LOST_FOUND_TEAMS);
        return view(i);
    }

    /** Lost &amp; found is handled by the Info desk and Security (and management). */
    private void requireLostFound(AuthUser user, UUID festivalId) {
        if (!access.scope(user, festivalId).lostFound()) throw ApiException.forbidden();
    }

    private ItemView view(LostFoundItem i) {
        return new ItemView(i.getId(), i.getKind(), i.getTitle(), i.getDescription(), i.getZoneId(), zones.name(i.getFestivalId(), i.getZoneId()),
                i.getPhotoFileId() == null ? null : "/api/files/" + i.getPhotoFileId(), i.getStatus(), i.getMatchedItemId(), i.getCreatedAt(), null);
    }

    private static ItemView withReporter(ItemView v, String name) {
        return new ItemView(v.id(), v.kind(), v.title(), v.description(), v.zoneId(), v.zoneName(), v.photoUrl(), v.status(),
                v.matchedItemId(), v.createdAt(), name);
    }

    private static Set<String> tokens(LostFoundItem i) {
        String s = Normalizer.normalize((i.getTitle() + " " + Objects.requireNonNullElse(i.getDescription(), "")).toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "");
        return Arrays.stream(s.split("[^a-z0-9]+")).filter(t -> t.length() > 2 && !STOP.contains(t)).collect(Collectors.toSet());
    }
}
