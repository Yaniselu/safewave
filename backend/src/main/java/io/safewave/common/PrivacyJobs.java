package io.safewave.common;

import io.safewave.auth.RefreshTokenRepository;
import io.safewave.help.HelpRequestRepository;
import io.safewave.report.ReportRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

/** Data minimisation: precise locations and stale sessions do not outlive their purpose. */
@Component
public class PrivacyJobs {
    private static final Logger log = LoggerFactory.getLogger(PrivacyJobs.class);

    private final ReportRepository reports;
    private final HelpRequestRepository help;
    private final RefreshTokenRepository refreshTokens;
    private final Duration locationRetention;

    public PrivacyJobs(ReportRepository reports, HelpRequestRepository help, RefreshTokenRepository refreshTokens,
                       @Value("${safewave.privacy.location-retention:24h}") Duration locationRetention) {
        this.reports = reports;
        this.help = help;
        this.refreshTokens = refreshTokens;
        this.locationRetention = locationRetention;
    }

    @Scheduled(initialDelay = 60_000, fixedDelay = 3_600_000)
    @Transactional
    public void purge() {
        Instant cutoff = Instant.now().minus(locationRetention);
        int r = reports.purgeLocationsResolvedBefore(cutoff);
        int h = help.purgeLocationsResolvedBefore(cutoff);
        int t = refreshTokens.deleteExpired(Instant.now());
        if (r + h + t > 0) log.info("Privacy purge: {} report locations, {} help locations, {} expired sessions", r, h, t);
    }
}
