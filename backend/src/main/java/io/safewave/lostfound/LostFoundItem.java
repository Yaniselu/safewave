package io.safewave.lostfound;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "lost_found_items")
@Getter
@Setter
public class LostFoundItem {
    @Id
    private UUID id = UUID.randomUUID();
    @Column(name = "festival_id", nullable = false)
    private UUID festivalId;
    @Column(name = "reporter_id", nullable = false)
    private UUID reporterId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private LostFoundKind kind;
    @Column(nullable = false)
    private String title;
    private String description;
    @Column(name = "zone_id")
    private UUID zoneId;
    @Column(name = "photo_file_id")
    private UUID photoFileId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private LostFoundStatus status = LostFoundStatus.OPEN;
    @Column(name = "matched_item_id")
    private UUID matchedItemId;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
