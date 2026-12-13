package io.safewave.files;

import io.safewave.common.ApiException;
import io.safewave.report.ReportRepository;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.UUID;

/** Serves uploaded images only to their owner or to organizers of the festival the image belongs to. */
@RestController
public class FileController {
    private final StoredFileRepository files;
    private final ReportRepository reports;
    private final AccessService access;

    private final io.safewave.lostfound.LostFoundRepository lostFound;

    public FileController(StoredFileRepository files, ReportRepository reports, AccessService access,
                          io.safewave.lostfound.LostFoundRepository lostFound) {
        this.files = files;
        this.reports = reports;
        this.access = access;
        this.lostFound = lostFound;
    }

    @GetMapping("/api/files/{id}")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> get(@PathVariable UUID id, AuthUser me) {
        StoredFile file = files.findById(id).orElseThrow(() -> ApiException.notFound("File"));
        boolean allowed = file.getOwnerId().equals(me.id());
        if (!allowed && me.isOrganizer()) {
            allowed = reports.findAll((root, q, cb) -> cb.equal(root.get("photoFileId"), id)).stream()
                    .anyMatch(r -> {
                        var scope = access.scopeOrNull(me, r.getFestivalId());
                        return scope != null && io.safewave.report.ReportService.visible(scope, r);
                    });
            if (!allowed) {
                var item = lostFound.findFirstByPhotoFileId(id);
                if (item != null) {
                    var scope = access.scopeOrNull(me, item.getFestivalId());
                    allowed = scope != null && scope.lostFound();
                }
            }
        }
        if (!allowed) throw ApiException.notFound("File");
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(file.getContentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .header("X-Content-Type-Options", "nosniff")
                .body(file.getData());
    }
}
