package io.safewave.common;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface AuditEventRepository extends JpaRepository<AuditEvent, Long> {
    long countByActionAndEntityId(String action, UUID entityId);
}
