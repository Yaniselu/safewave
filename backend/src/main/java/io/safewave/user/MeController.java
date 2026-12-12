package io.safewave.user;

import java.time.Duration;
import org.springframework.http.ResponseEntity;
import org.springframework.http.ResponseCookie;
import org.springframework.http.HttpHeaders;
import io.safewave.security.SecurityProperties;
import io.safewave.demo.DemoProperties;
import io.safewave.auth.ClientApp;
import io.safewave.auth.AuthDtos;
import io.safewave.auth.AuthService;
import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.FestivalRepository;
import io.safewave.files.ImageService;
import io.safewave.files.StoredFile;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.MediaType;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.UUID;

@RestController
@RequestMapping("/api/me")
public class MeController {
    private final UserRepository users;
    private final FestivalRepository festivals;
    private final AuthService auth;
    private final ImageService images;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final DemoProperties demo;
    private final SecurityProperties props;

    public MeController(UserRepository users, FestivalRepository festivals, AuthService auth, ImageService images,
                        RateLimiter limiter, AuditService audit, DemoProperties demo, SecurityProperties props) {
        this.demo = demo;
        this.props = props;
        this.users = users;
        this.festivals = festivals;
        this.auth = auth;
        this.images = images;
        this.limiter = limiter;
        this.audit = audit;
    }

    public record UpdateProfile(@NotBlank @Size(min = 2, max = 60) String displayName) {}
    public record SelectFestival(@NotNull UUID festivalId) {}
    public record ChangePassword(@NotBlank @Size(max = 128) String currentPassword, @NotBlank @Size(min = 10, max = 128) String newPassword) {}

    @PostMapping("/password")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void changePassword(AuthUser me, @Valid @RequestBody ChangePassword req) {
        limiter.require("pw:" + me.id(), 5, 5);
        User user = load(me);
        // The shared demo logins stay usable for everyone; the admin account is the exception.
        if (demo.enabled() && user.getEmail().endsWith("@demo.safewave.app") && !user.getEmail().equals(io.safewave.demo.DemoAccounts.ADMIN_EMAIL)) {
            throw io.safewave.common.ApiException.badRequest("Demo accounts keep their password");
        }
        auth.changePassword(me.id(), req.currentPassword(), req.newPassword());
    }

    /**
     * Deletes the caller's account and its data (App Store guideline 5.1.1(v)). Also clears both
     * refresh cookies, so no session survives.
     */
    @DeleteMapping
    public ResponseEntity<Void> delete(AuthUser me) {
        limiter.require("delete:" + me.id(), 3, 3);
        auth.deleteAccount(me.id(), demo.enabled());
        ResponseEntity.HeadersBuilder<?> res = ResponseEntity.noContent();
        for (ClientApp app : ClientApp.values()) {
            res.header(HttpHeaders.SET_COOKIE, ResponseCookie.from(app.cookieName(), "").httpOnly(true).secure(props.secureCookies())
                    .sameSite("Strict").path("/api/auth").maxAge(Duration.ZERO).build().toString());
        }
        return res.build();
    }

    @GetMapping
    @Transactional(readOnly = true)
    public AuthDtos.UserView me(AuthUser me) {
        return auth.view(load(me));
    }

    @PatchMapping
    @Transactional
    public AuthDtos.UserView update(AuthUser me, @Valid @RequestBody UpdateProfile req) {
        User user = load(me);
        user.setDisplayName(Text.cleanLine(req.displayName()));
        return auth.view(user);
    }

    @PutMapping("/festival")
    @Transactional
    public AuthDtos.UserView selectFestival(AuthUser me, @Valid @RequestBody SelectFestival req) {
        if (!festivals.existsById(req.festivalId())) throw ApiException.notFound("Festival");
        User user = load(me);
        user.setSelectedFestivalId(req.festivalId());
        return auth.view(user);
    }

    @PostMapping(value = "/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public AuthDtos.UserView uploadAvatar(AuthUser me, @RequestParam("file") MultipartFile file) {
        limiter.require("avatar:" + me.id(), 5, 5);
        StoredFile stored = images.store(file, me.id());
        User user = load(me);
        user.setAvatarFileId(stored.getId());
        audit.record(me.id(), "AVATAR_UPDATED", "user", me.id(), null);
        return auth.view(user);
    }

    @DeleteMapping("/avatar")
    @Transactional
    public AuthDtos.UserView deleteAvatar(AuthUser me) {
        User user = load(me);
        user.setAvatarFileId(null);
        return auth.view(user);
    }

    private User load(AuthUser me) {
        return users.findById(me.id()).orElseThrow(() -> ApiException.notFound("User"));
    }
}
