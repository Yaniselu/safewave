package io.safewave.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import java.io.IOException;

final class ProblemResponses {
    private ProblemResponses() {}

    static void unauthorized(HttpServletRequest req, HttpServletResponse res, Exception ex) throws IOException {
        write(res, 401, "Unauthorized", "unauthenticated", "Please sign in again");
    }

    static void forbidden(HttpServletRequest req, HttpServletResponse res, Exception ex) throws IOException {
        write(res, 403, "Forbidden", "forbidden", "You do not have access to this resource");
    }

    private static void write(HttpServletResponse res, int status, String title, String code, String detail) throws IOException {
        res.setStatus(status);
        res.setContentType("application/problem+json");
        res.getWriter().write("{\"title\":\"" + title + "\",\"status\":" + status + ",\"code\":\"" + code + "\",\"detail\":\"" + detail + "\"}");
    }
}
