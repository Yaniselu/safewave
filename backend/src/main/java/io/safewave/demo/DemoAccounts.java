package io.safewave.demo;

import io.safewave.auth.AuthDtos;
import io.safewave.user.Role;
import io.safewave.user.User;
import io.safewave.user.UserRepository;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/** The fixed demo identities. Admin is deliberately not available for one-tap login. */
@Component
public class DemoAccounts {
    public static final String PARTICIPANT_EMAIL = "ana@demo.safewave.app";
    public static final String STAFF_EMAIL = "mihai.medic@demo.safewave.app";
    public static final String MANAGER_EMAIL = "elena.ops@demo.safewave.app";
    public static final String ADMIN_EMAIL = "admin@demo.safewave.app";

    private static final Map<String, String> ONE_TAP = Map.of(
            "participant", PARTICIPANT_EMAIL,
            "staff", STAFF_EMAIL,
            "manager", MANAGER_EMAIL);

    private final UserRepository users;

    public DemoAccounts(UserRepository users) { this.users = users; }

    public List<AuthDtos.DemoAccount> publicAccounts() {
        return List.of(
                new AuthDtos.DemoAccount("participant", "Ana · Participant", "Festival-goer with the mobile app", Role.PARTICIPANT),
                new AuthDtos.DemoAccount("manager", "Elena · Operations manager", "Runs the control room", Role.MANAGER),
                new AuthDtos.DemoAccount("staff", "Mihai · Medical staff", "Field responder", Role.STAFF));
    }

    public Optional<User> resolve(String key) {
        String email = ONE_TAP.get(key == null ? "" : key.toLowerCase());
        return email == null ? Optional.empty() : users.findByEmail(email);
    }
}
