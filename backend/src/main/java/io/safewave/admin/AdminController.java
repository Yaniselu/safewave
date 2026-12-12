package io.safewave.admin;

import io.safewave.security.AuthUser;
import io.safewave.user.Role;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final AdminService service;

    public AdminController(AdminService service) { this.service = service; }

    @GetMapping("/accounts")
    public AdminService.AccountList accounts(AuthUser user, @RequestParam(required = false) String q, @RequestParam(required = false) Role role) {
        return service.list(user, q, role);
    }

    @PostMapping("/accounts")
    @ResponseStatus(HttpStatus.CREATED)
    public AdminService.Credentials create(AuthUser user, @Valid @RequestBody AdminService.CreateRequest req) { return service.create(user, req); }

    @PatchMapping("/accounts/{id}")
    public AdminService.AccountView update(AuthUser user, @PathVariable UUID id, @Valid @RequestBody AdminService.UpdateRequest req) {
        return service.update(user, id, req);
    }

    @PostMapping("/accounts/{id}/reset-password")
    public AdminService.Credentials reset(AuthUser user, @PathVariable UUID id) { return service.resetPassword(user, id); }

    @GetMapping("/audit")
    public List<AdminService.AuditView> audit(AuthUser user, @RequestParam(defaultValue = "100") int limit, @RequestParam(required = false) String action) {
        return service.audit(user, limit, action);
    }
}
