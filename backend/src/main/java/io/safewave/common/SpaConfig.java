package io.safewave.common;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

import java.io.IOException;
import java.time.Duration;
import java.util.List;

/**
 * Serves the two single-page apps from one origin: SAFEWAVE MOBILE at / and SAFEWAVE CONTROL at
 * /control/. Unknown client-side routes fall back to the app's index.html; API and WebSocket
 * paths never do, so a mistyped API URL is a real 404.
 */
@Configuration
public class SpaConfig implements WebMvcConfigurer {
    private static final List<String> HASHED = List.of("chunk-*.js", "main-*.js", "polyfills-*.js", "styles-*.css", "worker-*.js");

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        // The resource handler sees an empty path for the bare app root, so map it explicitly.
        registry.addRedirectViewController("/control", "/control/");
        registry.addViewController("/control/").setViewName("forward:/control/index.html");
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        // Build output with a content hash in its name never changes: cache it for a year so a repeat
        // visit (or a phone with a weak festival signal) loads the app without a single network round trip.
        CacheControl immutable = CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable();
        CacheControl assets = CacheControl.maxAge(Duration.ofDays(1)).cachePublic().staleWhileRevalidate(Duration.ofDays(7));
        for (String app : new String[] {"/control/", "/"}) {
            String loc = "classpath:/static" + app;
            registry.addResourceHandler(HASHED.stream().map(h -> app + h).toArray(String[]::new))
                    .addResourceLocations(loc).setCacheControl(immutable);
            registry.addResourceHandler(app + "media/**").addResourceLocations(loc + "media/").setCacheControl(immutable);
            registry.addResourceHandler(app + "img/**").addResourceLocations(loc + "img/").setCacheControl(assets);
            registry.addResourceHandler(app + "assets/**").addResourceLocations(loc + "assets/").setCacheControl(assets);
        }
        registry.addResourceHandler("/control/**")
                .addResourceLocations("classpath:/static/control/")
                .setCacheControl(CacheControl.noCache())
                .resourceChain(true)
                .addResolver(new SpaResolver("static/control/index.html"));
        registry.addResourceHandler("/**")
                .addResourceLocations("classpath:/static/")
                .setCacheControl(CacheControl.noCache())
                .resourceChain(true)
                .addResolver(new SpaResolver("static/index.html"));
    }

    private static final class SpaResolver extends PathResourceResolver {
        private final String index;

        SpaResolver(String index) { this.index = index; }

        @Override
        protected Resource getResource(String path, Resource location) throws IOException {
            if (path.startsWith("api/") || path.equals("api") || path.startsWith("ws") || path.startsWith("actuator")) return null;
            Resource r = location.createRelative(path);
            if (r.exists() && r.isReadable() && !path.endsWith("/")) return r;
            if (path.contains(".")) return null;
            Resource fallback = new ClassPathResource(index);
            return fallback.exists() ? fallback : null;
        }
    }
}
