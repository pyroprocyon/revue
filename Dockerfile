# The app image: Spring Boot serving the API and the React production build at one address.
# `make up` builds it through Docker Compose, and the host builds it for deployment.
# There is no `# syntax=` line on purpose: it would fetch a floating Dockerfile frontend image.
# Docker's built-in frontend already supports the cache mounts used below.
# The image also holds Java's AOT cache for faster starts; see the runtime stage.
# The build context is the repo root, so both the frontend and the backend are available.

# CI supplies these directories as named contexts when runner caches are available.
FROM scratch AS npm-cacache
FROM scratch AS maven-repository

# ---- Frontend stage: build the React app with the pinned Node version.
FROM node:26.13.0-bookworm-slim AS frontend

WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    --mount=from=npm-cacache,target=/npm-cacache \
    mkdir -p /root/.npm/_cacache \
 && cp -a /npm-cacache/. /root/.npm/_cacache/ \
 && npm ci --prefer-offline
COPY frontend/ ./
# Type-checks, builds into dist/ and writes .br and .gz copies of the text files.
RUN npm run build

FROM ghcr.io/gitleaks/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f AS secret-scanner

# This image supplies Maven 3.10.0, the version pinned by backend/.mvn/wrapper/maven-wrapper.properties.
FROM maven@sha256:6f82f859270d10c423374100049eb7837294390aaa21b50bb94b549b28b70d46 AS maven-toolchain

FROM eclipse-temurin:25.0.5_8-jdk-alpine AS jdk

# ---- Build stage: package the Spring Boot jar.
FROM jdk AS build

WORKDIR /build
COPY backend/ ./
# The shared set files. pom.xml packages ../content/public into the jar, and ../content from
# /build is /content.
COPY content/public/ /content/public/
COPY --from=frontend /frontend/src/shared/navigation/browser-routes.json /frontend/src/shared/navigation/browser-routes.json
# Spring Boot serves the files under static/ in the jar. The backend tests use their own small
# copy in src/test/resources instead, so they don't need a frontend build.
COPY --from=frontend /frontend/dist/ ./src/main/resources/static/
COPY --from=frontend /frontend/dist/index.html ./src/main/resources/templates/app.html

# Tests need Docker for Testcontainers, so they run in `make test` and CI, not here.
# The cache mount keeps downloaded dependencies between builds.
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    --mount=from=maven-toolchain,source=/usr/share/maven,target=/usr/share/maven \
    --mount=from=maven-repository,target=/maven-repository \
    mkdir -p /root/.m2/repository \
 && cp -a /maven-repository/. /root/.m2/repository/ \
 && /usr/share/maven/bin/mvn --settings .mvn/docker-settings.xml \
      --batch-mode --no-transfer-progress --ignore-transitive-repositories -DskipTests package \
 && cp target/revue-*.jar /build/app.jar \
 && java -Djarmode=tools -jar /build/app.jar extract --destination /build/extracted

RUN --network=none --mount=from=frontend,source=/frontend,target=/release-frontend \
    --mount=from=secret-scanner,source=/usr/bin/gitleaks,target=/usr/local/bin/gitleaks \
    java config/release/com/revue/tools/VerifyPublicArtifact.java /release-frontend/dist /build/extracted \
 && gitleaks dir --no-banner --redact=100 --ignore-gitleaks-allow /release-frontend/dist

# Temurin's JRE image adds 60 MB of default class-sharing archives, which the AOT cache replaces,
# and 22 MB of Alpine packages for fonts, locales, time zones and certificate import, which the app
# doesn't use. This links the same JRE modules except jdk.localedata, 27 MB of formatting data for
# other languages, because the server formats text only in English. It also leaves out the debugger
# agent, the Graal compiler and the incubator modules, which load only when a JVM option asks for
# them. Like Temurin's JRE, it strips debug attributes, so JDK stack frames show no line numbers.
FROM jdk AS java-runtime
RUN jlink --strip-java-debug-attributes --no-header-files --no-man-pages --output /java-runtime \
      --add-modules java.se,java.smartcardio \
      --add-modules jdk.accessibility,jdk.charsets,jdk.crypto.cryptoki,jdk.dynalink,jdk.httpserver \
      --add-modules jdk.jfr,jdk.jsobject,jdk.management,jdk.management.agent,jdk.management.jfr \
      --add-modules jdk.naming.dns,jdk.naming.rmi,jdk.net,jdk.nio.mapmode,jdk.sctp \
      --add-modules jdk.security.auth,jdk.security.jgss,jdk.unsupported,jdk.xml.dom,jdk.zipfs

# ---- Runtime stage: only the Java runtime and the app.
FROM alpine:3.24

ENV JAVA_HOME=/opt/java/openjdk
ENV PATH=$JAVA_HOME/bin:$PATH
COPY --from=java-runtime /java-runtime $JAVA_HOME
# On Linux, Java reads no font, not even one bundled in the jar, until Fontconfig lists at least
# one system font. The link-preview typeface is that font.
# libsodium hashes passwords; SodiumPasswordEncoder records how much time it saves.
RUN apk add --no-cache fontconfig libsodium
COPY --from=build /build/target/classes/fonts/*.ttf /usr/share/fonts/inter/

# Run as a dedicated user with no login shell, not as root.
RUN adduser -S -H -s /sbin/nologin revue

# Production settings, from application-prod.properties. Docker Compose sets another profile
# for local development, which runs over plain HTTP.
ENV SPRING_PROFILES_ACTIVE=prod
# On the half-CPU instance, higher compiler tiers competed with startup and synchronized reviews.
ENV JDK_JAVA_OPTIONS="-XX:TieredStopAtLevel=1 --enable-native-access=ALL-UNNAMED"
# Stops a build or start whose image lost libsodium.
ENV REVUE_PASSWORD_HASHER_NATIVE_REQUIRED=true

WORKDIR /app
# The jar's extracted form: app.jar holds the app's own classes and names the libraries in lib/.
# Java's AOT cache below works only with this form, not with the single executable jar.
COPY --from=build /build/extracted/ ./

# Java's ahead-of-time cache. A training run starts the app once and saves the classes the JVM
# loaded and linked, so later starts skip that work. spring.context.exit=onRefresh stops the app
# once its beans exist, before the web server starts. The host's build has no database, so the run
# points at a closed local port and turns off what would connect or wait: Flyway, Hibernate's
# schema check and metadata lookup, the pool's fail-fast check, the content loader and the
# account-lock, sign-in, Today and rating warm-ups. Two log levels hide the expected warnings this
# causes: Spring failing to read the database name, and Hibernate saying the dialect setting isn't
# needed, which it is here, because the run never reads the database's metadata.
# The run also draws one link image, so the cache holds the drawing classes and a runtime image
# that can't load the typeface fails here.
# The cache only works with this same JVM, classpath and jar timestamps, so it's made here, in the
# runtime image, with the same JVM options as the start command. If a start can't use the cache,
# Java warns and starts without it.
# -XX:MaxRAM=512m sizes the training JVM like the 512 MB instance, whatever the build machine has.
# The heap decides how Java stores object references: above 32 GB, compressed references are off.
# Without this flag, a build machine with 58 GB or more makes a cache the 512 MB instance rejects,
# as Render's first deploy with the cache showed.
# HotSpot warns about classes it deliberately excludes from the cache, such as generated proxies.
# The last command checks that a 512 MB start can use the cache, and fails the build if not.
RUN java -Xlog:aot=error -XX:AOTCacheOutput=app.aot -XX:MaxRAM=512m -Xms64m -XX:MaxRAMPercentage=45 -XX:+UseSerialGC \
      -Dspring.context.exit=onRefresh \
      -Dspring.datasource.url=jdbc:postgresql://127.0.0.1:1/aot-training \
      -Dspring.datasource.hikari.initialization-fail-timeout=-1 \
      -Dspring.datasource.hikari.connection-timeout=250 \
      -Dspring.flyway.enabled=false \
      -Drevue.content.publish=false \
      -Drevue.account-lock.warm-up=false \
      -Drevue.sign-in.warm-up=false \
      -Drevue.today.warm-up=false \
      -Drevue.rating.warm-up=false \
      -Drevue.link-image.training=true \
      -Dspring.jpa.hibernate.ddl-auto=none \
      -Dspring.jpa.database-platform=org.hibernate.dialect.PostgreSQLDialect \
      -Dspring.jpa.properties.hibernate.boot.allow_jdbc_metadata_access=false \
      -Dlogging.level.org.springframework.jdbc.support.SQLErrorCodesFactory=ERROR \
      -Dlogging.level.org.hibernate.orm.deprecation=ERROR \
      -jar app.jar \
 && java -XX:AOTCache=app.aot -XX:AOTMode=on -XX:MaxRAM=512m -Xms64m -XX:MaxRAMPercentage=45 -XX:+UseSerialGC \
      -cp app.jar -version

USER revue
# 8080 by default. The production profile listens on PORT instead when the host sets it.
EXPOSE 8080
# Render Starter has 512 MB of memory and 0.5 CPU. Cap the heap at 45% of the container's memory,
# leaving room for the AOT cache, class metadata, thread stacks and other native allocations.
# The Serial collector suits this CPU budget. Measure memory under load before raising the cap.
# -Xms64m starts the heap at 64 MB instead of about 8 MB (1/64 of 512 MB). The Serial collector
# copies the AOT cache's stored heap objects into the heap at startup, and they no longer fit in
# 8 MB once the app loads its JPA repositories: the check above then fails with "archived heap
# objects cannot be loaded". On 2026-11-07 the cache needed 12 MB, so 64 MB leaves room to grow,
# and Spring's startup grows the heap past 64 MB anyway.
ENTRYPOINT ["java", "-XX:AOTCache=app.aot", "-Xms64m", "-XX:MaxRAMPercentage=45", "-XX:+UseSerialGC", "-jar", "app.jar"]
