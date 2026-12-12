package io.safewave.security;

import io.safewave.common.ApiException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.concurrent.ConcurrentHashMap;

/**
 * In-memory token-bucket limiter. Good for a single instance; swap for a shared store
 * (Redis/Postgres) when running several replicas.
 */
@Component
public class RateLimiter {
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    /** @return true if the call is allowed. */
    public boolean tryConsume(String key, int capacity, int perMinute) {
        Bucket b = buckets.computeIfAbsent(key, k -> new Bucket(capacity, perMinute));
        return b.tryConsume();
    }

    public void require(String key, int capacity, int perMinute) {
        if (!tryConsume(key, capacity, perMinute)) throw ApiException.tooManyRequests();
    }

    @Scheduled(fixedDelay = 300_000)
    void evictIdle() {
        long cutoff = System.nanoTime() - 600_000_000_000L;
        buckets.entrySet().removeIf(e -> e.getValue().lastRefill < cutoff);
    }

    private static final class Bucket {
        private final int capacity;
        private final double refillPerNano;
        private double tokens;
        private long lastRefill;

        Bucket(int capacity, int perMinute) {
            this.capacity = capacity;
            this.refillPerNano = perMinute / 60_000_000_000d;
            this.tokens = capacity;
            this.lastRefill = System.nanoTime();
        }

        synchronized boolean tryConsume() {
            long now = System.nanoTime();
            tokens = Math.min(capacity, tokens + (now - lastRefill) * refillPerNano);
            lastRefill = now;
            if (tokens >= 1) {
                tokens -= 1;
                return true;
            }
            return false;
        }
    }
}
