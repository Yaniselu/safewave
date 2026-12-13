package io.safewave.ticket;

import io.safewave.common.ApiException;
import io.safewave.common.AuditService;
import io.safewave.common.Text;
import io.safewave.festival.Festival;
import io.safewave.festival.FestivalService;
import io.safewave.festival.FestivalStatus;
import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.RateLimiter;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Ticket check: a participant links their festival ticket to their account once. One ticket,
 * one account. Organizers import ticket codes from their ticketing provider (only hashes are kept).
 */
@Service
public class TicketService {
    private final FestivalTicketRepository tickets;
    private final FestivalService festivals;
    private final UserRepository users;
    private final AccessService access;
    private final RateLimiter limiter;
    private final AuditService audit;

    public TicketService(FestivalTicketRepository tickets, FestivalService festivals, UserRepository users, AccessService access,
                         RateLimiter limiter, AuditService audit) {
        this.tickets = tickets;
        this.festivals = festivals;
        this.users = users;
        this.access = access;
        this.limiter = limiter;
        this.audit = audit;
    }

    public record VerifyRequest(@NotBlank @Size(max = 64) String code) {}
    public record TicketView(UUID festivalId, String festivalName, String ticketType, Instant verifiedAt) {}
    public record ImportRequest(@NotNull @Size(min = 1, max = 5000) List<@NotBlank @Size(max = 64) String> codes,
                                @Size(max = 60) String ticketType) {}
    public record ImportResult(int imported, int skipped) {}
    public record TicketStats(long total, long verified) {}

    @Transactional
    public TicketView verify(AuthUser user, UUID festivalId, String code) {
        // Few attempts per minute: ticket codes must not be guessable by brute force.
        limiter.require("ticket:" + user.id(), 5, 5);
        Festival f = festivals.require(festivalId);
        if (f.getStatus() == FestivalStatus.ENDED) throw ApiException.badRequest("This festival has ended");
        String normalized = TicketCodes.normalize(code);
        if (normalized.length() < 6) throw ApiException.badRequest("Ticket codes are at least 6 letters or digits long");
        FestivalTicket t = tickets.findByFestivalIdAndCodeHash(festivalId, TicketCodes.hash(festivalId, normalized))
                .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, "ticket_not_found",
                        "We couldn't find this ticket for " + f.getName() + ". Check the code on your ticket or e-mail."));
        if (t.getUserId() != null && !t.getUserId().equals(user.id())) {
            throw new ApiException(HttpStatus.CONFLICT, "ticket_claimed", "This ticket is already linked to another account. Ask the info point for help.");
        }
        if (t.getUserId() == null) {
            t.setUserId(user.id());
            t.setClaimedAt(Instant.now());
            audit.record(user.id(), "ticket.verify", "festival_ticket", t.getId(), f.getName());
        }
        User u = users.findById(user.id()).orElseThrow(() -> ApiException.notFound("User"));
        u.setSelectedFestivalId(festivalId);
        return new TicketView(festivalId, f.getName(), t.getTicketType(), t.getClaimedAt());
    }

    @Transactional(readOnly = true)
    public List<TicketView> mine(AuthUser user) {
        return tickets.findByUserIdOrderByClaimedAtDesc(user.id()).stream().map(t -> {
            Festival f = festivals.require(t.getFestivalId());
            return new TicketView(f.getId(), f.getName(), t.getTicketType(), t.getClaimedAt());
        }).toList();
    }

    @Transactional(readOnly = true)
    public TicketStats stats(AuthUser user, UUID festivalId) {
        access.requireFullScope(user, festivalId);
        return new TicketStats(tickets.countByFestivalId(festivalId), tickets.countByFestivalIdAndUserIdIsNotNull(festivalId));
    }

    @Transactional
    public ImportResult importCodes(AuthUser user, UUID festivalId, ImportRequest req) {
        access.requireManager(user, festivalId);
        String type = Text.cleanLine(req.ticketType());
        if (type == null) type = "General admission";
        Set<String> seen = new HashSet<>();
        int imported = 0, skipped = 0;
        for (String code : req.codes()) {
            String n = TicketCodes.normalize(code);
            String hash = TicketCodes.hash(festivalId, n);
            if (n.length() < 6 || !seen.add(hash) || tickets.existsByFestivalIdAndCodeHash(festivalId, hash)) { skipped++; continue; }
            FestivalTicket t = new FestivalTicket();
            t.setFestivalId(festivalId);
            t.setCodeHash(hash);
            t.setTicketType(type);
            tickets.save(t);
            imported++;
        }
        audit.record(user.id(), "ticket.import", "festival", festivalId, imported + " imported, " + skipped + " skipped");
        return new ImportResult(imported, skipped);
    }

    /** Which of these users have a verified ticket for the festival. */
    @Transactional(readOnly = true)
    public Set<UUID> verified(UUID festivalId, Collection<UUID> userIds) {
        if (userIds.isEmpty()) return Set.of();
        return tickets.findVerifiedUsers(festivalId, userIds);
    }
}
