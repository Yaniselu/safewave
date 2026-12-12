package io.safewave.notification;

import io.safewave.common.ApiException;
import io.safewave.realtime.RealtimePublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class NotificationService {
    private final NotificationRepository repo;
    private final RealtimePublisher realtime;

    public NotificationService(NotificationRepository repo, RealtimePublisher realtime) {
        this.repo = repo;
        this.realtime = realtime;
    }

    public record NotificationView(UUID id, NotificationKind kind, String title, String body, String refType,
                                   UUID refId, boolean read, Instant createdAt) {
        static NotificationView of(Notification n) {
            return new NotificationView(n.getId(), n.getKind(), n.getTitle(), n.getBody(), n.getRefType(), n.getRefId(),
                    n.getReadAt() != null, n.getCreatedAt());
        }
    }

    @Transactional
    public void notify(UUID userId, NotificationKind kind, String title, String body, String refType, UUID refId) {
        Notification n = new Notification();
        n.setUserId(userId);
        n.setKind(kind);
        n.setTitle(title);
        n.setBody(body);
        n.setRefType(refType);
        n.setRefId(refId);
        repo.save(n);
        realtime.toUser(userId, "notification", NotificationView.of(n));
    }

    @Transactional(readOnly = true)
    public List<NotificationView> list(UUID userId) {
        return repo.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, 50)).stream().map(NotificationView::of).toList();
    }

    @Transactional(readOnly = true)
    public long unread(UUID userId) {
        return repo.countByUserIdAndReadAtIsNull(userId);
    }

    @Transactional
    public void markRead(UUID userId, UUID id) {
        Notification n = repo.findById(id).filter(x -> x.getUserId().equals(userId)).orElseThrow(() -> ApiException.notFound("Notification"));
        if (n.getReadAt() == null) n.setReadAt(Instant.now());
    }

    @Transactional
    public void markAllRead(UUID userId) {
        repo.markAllRead(userId, Instant.now());
    }
}
