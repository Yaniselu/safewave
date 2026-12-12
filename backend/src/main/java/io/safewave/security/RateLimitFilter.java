package io.safewave.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/** Coarse per-IP limits in front of the API; finer per-user limits live in the services. */
public class RateLimitFilter extends OncePerRequestFilter {
    private final RateLimiter limiter;

    public RateLimitFilter(RateLimiter limiter) { this.limiter = limiter; }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String ip = req.getRemoteAddr();
        boolean authEndpoint = req.getRequestURI().startsWith("/api/auth/");
        boolean allowed = authEndpoint
                ? limiter.tryConsume("ip-auth:" + ip, 20, 20)
                : limiter.tryConsume("ip:" + ip, 300, 600);
        if (!allowed) {
            res.setStatus(429);
            res.setHeader("Retry-After", "30");
            res.setContentType("application/problem+json");
            res.getWriter().write("{\"title\":\"Too Many Requests\",\"status\":429,\"code\":\"rate_limited\",\"detail\":\"Too many requests. Please slow down and try again shortly.\"}");
            return;
        }
        chain.doFilter(req, res);
    }
}
