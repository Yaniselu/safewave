package io.safewave.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.Semaphore;

/**
 * First line of defence in front of the API, before any database work:
 * <ul>
 *   <li><b>Load shedding</b>: at most {@value #MAX_IN_FLIGHT} API requests are processed at once; above that the
 *       server answers 503 straight away instead of queueing until it falls over.</li>
 *   <li><b>Rate limits</b> per signed-in user (verified token) and per client IP, with a tighter budget on the
 *       sign-in endpoints. The IP comes from Cloudflare's {@code CF-Connecting-IP} when present (it cannot be
 *       spoofed through Cloudflare), otherwise from the socket. A forwarded client IP (Vercel rewrite) only splits
 *       the budget of the proxy's own IP further; it never raises it.</li>
 *   <li><b>Body size</b>: JSON bodies are capped at {@value #MAX_JSON_BYTES} bytes (uploads have their own multipart limit).</li>
 * </ul>
 * Finer per-action limits (reports, help, alerts, chat…) live in the services.
 */
public class RateLimitFilter extends OncePerRequestFilter {
    static final int MAX_IN_FLIGHT = 160;
    static final int MAX_JSON_BYTES = 256 * 1024;
    private static final String TOO_MANY = "{\"title\":\"Too Many Requests\",\"status\":429,\"code\":\"rate_limited\",\"detail\":\"Too many requests. Please slow down and try again shortly.\"}";
    private static final String BUSY = "{\"title\":\"Service Unavailable\",\"status\":503,\"code\":\"busy\",\"detail\":\"The server is very busy. Please try again in a moment.\"}";
    private static final String TOO_LARGE = "{\"title\":\"Payload Too Large\",\"status\":413,\"code\":\"too_large\",\"detail\":\"The request is too large.\"}";

    private final RateLimiter limiter;
    private final JwtService jwt;
    private final Semaphore inFlight = new Semaphore(MAX_IN_FLIGHT);

    public RateLimitFilter(RateLimiter limiter, JwtService jwt) {
        this.limiter = limiter;
        this.jwt = jwt;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return !uri.startsWith("/api/") && !uri.startsWith("/ws");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String uri = req.getRequestURI();
        String ip = clientIp(req);

        if (uri.startsWith("/ws")) {
            // WebSocket handshakes: a reconnect storm from one address must not exhaust the server.
            if (!limiter.tryConsume("ws:" + ip, 30, 60)) { reject(res, 429, TOO_MANY); return; }
            chain.doFilter(req, res);
            return;
        }

        String forwarded = header(req, "X-Real-IP");
        boolean authEndpoint = uri.startsWith("/api/auth/");
        boolean allowed;
        if (authEndpoint) {
            // Sign-in, register, refresh: tight per client, and a ceiling per network address.
            allowed = limiter.tryConsume("auth-net:" + ip, 120, 120)
                    && limiter.tryConsume("auth:" + ip + "|" + (forwarded == null ? "" : forwarded), 20, 20);
        } else {
            UUID user = verifiedUser(req);
            allowed = user != null
                    ? limiter.tryConsume("user:" + user, 300, 600)
                    : limiter.tryConsume("ip:" + ip + "|" + (forwarded == null ? "" : forwarded), 200, 400)
                      && limiter.tryConsume("net:" + ip, 1500, 3000);
        }
        if (!allowed) { reject(res, 429, TOO_MANY); return; }

        long len = req.getContentLengthLong();
        String type = req.getContentType();
        boolean multipart = type != null && type.toLowerCase().startsWith("multipart/");
        if (!multipart && len > MAX_JSON_BYTES) { reject(res, 413, TOO_LARGE); return; }

        if (!inFlight.tryAcquire()) {
            res.setHeader("Retry-After", "5");
            reject(res, 503, BUSY);
            return;
        }
        try {
            chain.doFilter(multipart ? req : new LimitedBody(req, MAX_JSON_BYTES), res);
        } finally {
            inFlight.release();
        }
    }

    private UUID verifiedUser(HttpServletRequest req) {
        String auth = req.getHeader("Authorization");
        if (auth == null || !auth.startsWith("Bearer ") || auth.length() > 4096) return null;
        try {
            return jwt.verify(auth.substring(7)).id();
        } catch (RuntimeException e) {
            return null; // the security chain answers 401 for bad tokens
        }
    }

    static String clientIp(HttpServletRequest req) {
        String cf = header(req, "CF-Connecting-IP");
        return cf != null ? cf : req.getRemoteAddr();
    }

    private static String header(HttpServletRequest req, String name) {
        String v = req.getHeader(name);
        if (v == null) return null;
        v = v.trim();
        return v.isEmpty() || v.length() > 64 ? null : v;
    }

    private static void reject(HttpServletResponse res, int status, String body) throws IOException {
        res.setStatus(status);
        if (status == 429) res.setHeader("Retry-After", "30");
        res.setContentType("application/problem+json");
        res.getWriter().write(body);
    }

    /** Stops reading a body (also a chunked one without Content-Length) once it passes the limit. */
    private static final class LimitedBody extends HttpServletRequestWrapper {
        private final int max;
        private ServletInputStream stream;

        LimitedBody(HttpServletRequest req, int max) {
            super(req);
            this.max = max;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (stream != null) return stream;
            ServletInputStream in = super.getInputStream();
            stream = new ServletInputStream() {
                private long read;

                @Override public int read() throws IOException {
                    int b = in.read();
                    if (b >= 0 && ++read > max) throw new IOException("Request body too large");
                    return b;
                }

                @Override public int read(byte[] buf, int off, int len) throws IOException {
                    int n = in.read(buf, off, len);
                    if (n > 0 && (read += n) > max) throw new IOException("Request body too large");
                    return n;
                }

                @Override public boolean isFinished() { return in.isFinished(); }
                @Override public boolean isReady() { return in.isReady(); }
                @Override public void setReadListener(ReadListener l) { in.setReadListener(l); }
            };
            return stream;
        }
    }
}
