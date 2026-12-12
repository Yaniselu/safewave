package io.safewave.lostfound;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface LostFoundRepository extends JpaRepository<LostFoundItem, UUID> {
    List<LostFoundItem> findTop50ByReporterIdOrderByCreatedAtDesc(UUID reporterId);

    List<LostFoundItem> findTop300ByFestivalIdOrderByCreatedAtDesc(UUID festivalId);

    boolean existsByPhotoFileId(UUID photoFileId);

    LostFoundItem findFirstByPhotoFileId(UUID photoFileId);
}
