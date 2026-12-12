# syntax=docker/dockerfile:1.7
# One image, one origin: Spring Boot serves the API, WebSockets, SAFEWAVE MOBILE at / and SAFEWAVE CONTROL at /control/.

# ---- 1. Frontends ------------------------------------------------------------
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build:all

# ---- 2. Backend (with both SPAs bundled as static resources) -----------------
FROM maven:3.9-eclipse-temurin-21 AS api
WORKDIR /api
COPY backend/pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY backend/src ./src
COPY --from=web /web/dist/mobile ./src/main/resources/static/
COPY --from=web /web/dist/control ./src/main/resources/static/control/
RUN mvn -q -B -DskipTests package && cp target/safewave.jar /safewave.jar

# ---- 3. Runtime --------------------------------------------------------------
FROM eclipse-temurin:21-jre-alpine
RUN addgroup -S safewave && adduser -S -G safewave -H safewave && apk add --no-cache wget
WORKDIR /app
COPY --from=api --chown=safewave:safewave /safewave.jar app.jar
USER safewave
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError" \
    SPRING_PROFILES_ACTIVE=prod
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=4s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-8080}/actuator/health/readiness || exit 1
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
