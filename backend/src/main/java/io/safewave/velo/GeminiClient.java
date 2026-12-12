package io.safewave.velo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.StreamSupport;

/**
 * Minimal Google Gemini REST client (generateContent with a JSON response schema).
 * The API key is read from the server environment (GEMINI_API_KEY) and sent only in the
 * x-goog-api-key header, never in a URL, a log line or a response to the apps.
 */
@Component
public class GeminiClient {
    private static final Logger log = LoggerFactory.getLogger(GeminiClient.class);

    public record Turn(String role, String text) {}

    private final VeloProperties props;
    private final JsonMapper json;
    private final HttpClient http;
    private final String key;
    private volatile String model;

    public GeminiClient(VeloProperties props, JsonMapper json) {
        this.props = props;
        this.json = json;
        String k = System.getenv("GEMINI_API_KEY");
        this.key = props.enabled() && k != null && !k.isBlank() ? k.trim() : null;
        this.model = props.model();
        HttpClient.Builder b = HttpClient.newBuilder().connectTimeout(props.timeout()).version(HttpClient.Version.HTTP_1_1);
        proxyFromEnv().ifPresent(b::proxy);
        this.http = b.build();
        log.info("Velo AI {}", key != null ? "enabled (Gemini model " + model + ")" : "using rule-based answers: GEMINI_API_KEY not set");
    }

    public boolean available() { return key != null; }

    public String model() { return model; }

    /** Calls generateContent and returns the JSON text of the first candidate. */
    public String generate(String system, List<Turn> turns, ObjectNode responseSchema, int maxTokens) {
        if (key == null) throw new IllegalStateException("Gemini not configured");
        ObjectNode body = json.createObjectNode();
        body.putObject("systemInstruction").putArray("parts").addObject().put("text", system);
        ArrayNode contents = body.putArray("contents");
        for (Turn t : turns) {
            ObjectNode c = contents.addObject();
            c.put("role", t.role());
            c.putArray("parts").addObject().put("text", t.text());
        }
        ObjectNode gen = body.putObject("generationConfig");
        gen.put("temperature", 0.4);
        gen.put("maxOutputTokens", maxTokens);
        gen.put("responseMimeType", "application/json");
        gen.set("responseSchema", responseSchema);
        ArrayNode safety = body.putArray("safetySettings");
        for (String cat : List.of("HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT")) {
            safety.addObject().put("category", cat).put("threshold", "BLOCK_MEDIUM_AND_ABOVE");
        }
        String payload = json.writeValueAsString(body);

        HttpResponse<String> res = post(model, payload);
        if (res.statusCode() == 404) {
            // The configured model was retired or renamed: pick the newest Flash model that supports generateContent.
            Optional<String> alt = newestFlashModel();
            if (alt.isPresent() && !alt.get().equals(model)) {
                log.warn("Gemini model {} not found, switching to {}", model, alt.get());
                model = alt.get();
                res = post(model, payload);
            }
        }
        if (res.statusCode() / 100 != 2) throw new IllegalStateException("Gemini HTTP " + res.statusCode());
        JsonNode root = json.readTree(res.body());
        JsonNode cand = root.path("candidates").path(0);
        String finish = cand.path("finishReason").asString("");
        if (!finish.isEmpty() && !finish.equals("STOP")) throw new IllegalStateException("Gemini stopped with " + finish);
        StringBuilder text = new StringBuilder();
        for (JsonNode p : cand.path("content").path("parts")) {
            if (!p.path("thought").asBoolean(false)) text.append(p.path("text").asString(""));
        }
        if (text.isEmpty()) throw new IllegalStateException("Gemini returned no text");
        return text.toString();
    }

    private HttpResponse<String> post(String m, String payload) {
        HttpRequest req = HttpRequest.newBuilder(URI.create(props.apiBase() + "/models/" + m + ":generateContent"))
                .timeout(props.timeout())
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", key)
                .POST(HttpRequest.BodyPublishers.ofString(payload))
                .build();
        return send(req);
    }

    private Optional<String> newestFlashModel() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(props.apiBase() + "/models?pageSize=200"))
                    .timeout(props.timeout()).header("x-goog-api-key", key).GET().build();
            HttpResponse<String> res = send(req);
            if (res.statusCode() / 100 != 2) return Optional.empty();
            JsonNode models = json.readTree(res.body()).path("models");
            return StreamSupport.stream(models.spliterator(), false)
                    .filter(n -> StreamSupport.stream(n.path("supportedGenerationMethods").spliterator(), false)
                            .anyMatch(x -> x.asString("").equals("generateContent")))
                    .map(n -> n.path("name").asString("").replaceFirst("^models/", ""))
                    .filter(n -> n.startsWith("gemini-") && n.contains("flash") && !n.contains("lite") && !n.contains("image")
                            && !n.contains("tts") && !n.contains("live") && !n.contains("exp") && !n.contains("preview"))
                    .max(Comparator.comparing(GeminiClient::versionKey));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    /** "gemini-2.5-flash" → 2.5, so newer versions sort last. */
    private static double versionKey(String name) {
        var m = java.util.regex.Pattern.compile("gemini-(\\d+(?:\\.\\d+)?)").matcher(name);
        return m.find() ? Double.parseDouble(m.group(1)) : 0;
    }

    private HttpResponse<String> send(HttpRequest req) {
        try {
            return http.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new IllegalStateException("Gemini request failed: " + e.getClass().getSimpleName());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Gemini request interrupted");
        }
    }

    /** Honour HTTPS_PROXY when the server runs behind an egress proxy (java.net.http ignores it by default). */
    private static Optional<ProxySelector> proxyFromEnv() {
        String p = Optional.ofNullable(System.getenv("HTTPS_PROXY")).orElse(System.getenv("https_proxy"));
        if (p == null || p.isBlank()) return Optional.empty();
        try {
            URI u = URI.create(p.contains("://") ? p : "http://" + p);
            if (u.getHost() == null) return Optional.empty();
            return Optional.of(ProxySelector.of(new InetSocketAddress(u.getHost(), u.getPort() > 0 ? u.getPort() : 80)));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
