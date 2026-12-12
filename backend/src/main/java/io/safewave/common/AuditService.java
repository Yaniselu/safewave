package io.safewave.common;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/** Append-only audit trail for security-relevant and organizer actions. Never stores personal data. */
@Service
public class AuditService {
    private final AuditEventRepository repo;

    public AuditService(AuditEventRepository repo) { this.repo = repo; }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(UUID actorId, String action, String entityType, UUID entityId, String detail) {
        AuditEvent e = new AuditEvent();
        e.setActorId(actorId);
        e.setAction(action);
        e.setEntityType(entityType);
        e.setEntityId(entityId);
        e.setDetail(Text.truncate(detail, 500));
        repo.save(e);
    }
}
