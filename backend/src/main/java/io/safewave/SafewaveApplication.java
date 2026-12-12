package io.safewave;

import java.net.URI;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@ConfigurationPropertiesScan
@EnableScheduling
@EnableAsync
public class SafewaveApplication {
    public static void main(String[] args) {
        useHostedDatabaseUrl(System.getenv("DATABASE_URL"));
        SpringApplication.run(SafewaveApplication.class, args);
    }

    /**
     * Hosting platforms (Render, Heroku, …) hand out "postgresql://user:password@host:port/db".
     * Spring needs a JDBC URL with the credentials apart, so translate it when that is what we got.
     */
    static void useHostedDatabaseUrl(String url) {
        if (url == null || !(url.startsWith("postgres://") || url.startsWith("postgresql://"))) return;
        URI u = URI.create(url);
        String port = u.getPort() > 0 ? ":" + u.getPort() : "";
        String query = u.getRawQuery() == null ? "" : "?" + u.getRawQuery();
        System.setProperty("spring.datasource.url", "jdbc:postgresql://" + u.getHost() + port + u.getRawPath() + query);
        String info = u.getRawUserInfo();
        if (info != null) {
            int i = info.indexOf(':');
            System.setProperty("spring.datasource.username", decode(i < 0 ? info : info.substring(0, i)));
            if (i >= 0) System.setProperty("spring.datasource.password", decode(info.substring(i + 1)));
        }
    }

    private static String decode(String s) {
        return java.net.URLDecoder.decode(s, java.nio.charset.StandardCharsets.UTF_8);
    }
}
