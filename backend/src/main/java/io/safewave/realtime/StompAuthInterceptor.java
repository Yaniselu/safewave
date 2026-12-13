package io.safewave.realtime;

import io.safewave.security.AccessService;
import io.safewave.security.AuthUser;
import io.safewave.security.JwtService;
import io.safewave.security.OpsScope;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Authenticates STOMP sessions with the access token sent in the CONNECT frame and
 * authorizes every SUBSCRIBE: organizer topics require staff access to that festival,
 * and clients may not publish anything.
 */
@Component
public class StompAuthInterceptor implements ChannelInterceptor {
    private static final Pattern FESTIVAL_TOPIC = Pattern.compile("^/topic/festival\\.([0-9a-f-]{36})\\.(public|ops(?:\\.([A-Z]{2,16}))?)$");

    private final JwtService jwt;
    private final AccessService access;

    public StompAuthInterceptor(JwtService jwt, AccessService access) {
        this.jwt = jwt;
        this.access = access;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) return message;

        switch (accessor.getCommand()) {
            case CONNECT -> {
                String header = accessor.getFirstNativeHeader("Authorization");
                if (header == null || !header.startsWith("Bearer ")) throw new MessageDeliveryException("Unauthenticated");
                AuthUser user;
                try {
                    user = jwt.verify(header.substring(7));
                } catch (Exception e) {
                    throw new MessageDeliveryException("Unauthenticated");
                }
                accessor.setUser(new StompPrincipal(user));
            }
            case SUBSCRIBE -> authorizeSubscribe(accessor);
            case SEND -> throw new MessageDeliveryException("Clients cannot publish");
            default -> { }
        }
        return message;
    }

    private void authorizeSubscribe(StompHeaderAccessor accessor) {
        AuthUser user = userOf(accessor.getUser());
        String dest = accessor.getDestination();
        if (user == null || dest == null) throw new MessageDeliveryException("Forbidden");
        if (dest.startsWith("/user/queue/")) return;
        Matcher m = FESTIVAL_TOPIC.matcher(dest);
        if (!m.matches()) throw new MessageDeliveryException("Forbidden");
        UUID festivalId = UUID.fromString(m.group(1));
        if (m.group(2).startsWith("ops")) {
            // Management listens on ".ops"; field staff only on their own team's ".ops.<TEAM>" topic.
            OpsScope scope = access.scopeOrNull(user, festivalId);
            if (scope == null || !scope.maySubscribe(m.group(3))) throw new MessageDeliveryException("Forbidden");
        }
    }

    private static AuthUser userOf(Principal p) {
        return p instanceof StompPrincipal sp ? sp.user() : null;
    }

    /** Principal name is the user id, so convertAndSendToUser(userId, ...) reaches every session of that user. */
    public static final class StompPrincipal extends UsernamePasswordAuthenticationToken {
        private final AuthUser user;

        StompPrincipal(AuthUser user) {
            super(user.id().toString(), null, List.of(new SimpleGrantedAuthority("ROLE_" + user.role().name())));
            this.user = user;
        }

        public AuthUser user() { return user; }
    }
}
