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

/**
 * Serves the two single-page apps from one origin: SAFEWAVE MOBILE at / and SAFEWAVE CONTROL at
 * /control/. Unknown client-side routes fall back to the app's index.html; API and WebSocket
 * paths never do, so a mistyped API URL is a real 404.
 */
@Configuration
public class SpaConfig implements WebMvcConfigurer {
    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        // The resource handler sees an empty path for the bare app root, so map it explicitly.
        registry.addRedirectViewController("/control", "/control/");
        registry.addViewController("/control/").setViewName("forward:/control/index.html");
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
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
