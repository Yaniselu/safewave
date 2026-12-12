package io.safewave.user;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {
    Optional<User> findByEmail(String email);
    Optional<User> findByFriendCode(String friendCode);
    boolean existsByEmail(String email);
    Optional<User> findByOauthProviderAndOauthSubject(String oauthProvider, String oauthSubject);
}
