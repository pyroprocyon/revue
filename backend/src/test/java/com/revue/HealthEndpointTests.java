package com.revue;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.availability.LivenessState;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.boot.health.registry.HealthContributorRegistry;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

/**
 * The health check is what Docker Compose, the host and an uptime monitor call. It must work without signing in, reveal
 * nothing beyond UP or DOWN, and expose database readiness separately from process liveness.
 */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.operations.token=test-only-operations-token-at-least-32-characters")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class HealthEndpointTests {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private HealthContributorRegistry healthContributors;

    @Autowired
    private ApplicationContext context;

    private static final String CREDENTIAL = "Bearer test-only-operations-token-at-least-32-characters";
    private static final String AVAILABILITY_EVENT = "service.availability_changed";

    @Test
    void processAvailabilityTransitionsAreLogged(CapturedOutput output) {
        int previousEvents = StructuredEvents.named(output, AVAILABILITY_EVENT).size();
        AvailabilityChangeEvent.publish(context, LivenessState.BROKEN);
        AvailabilityChangeEvent.publish(context, LivenessState.CORRECT);
        AvailabilityChangeEvent.publish(context, ReadinessState.REFUSING_TRAFFIC);
        AvailabilityChangeEvent.publish(context, ReadinessState.ACCEPTING_TRAFFIC);

        var events = StructuredEvents.named(output, AVAILABILITY_EVENT);
        var transitions = events.subList(previousEvents, events.size());
        assertThat(transitions).filteredOn(event -> "liveness".equals(event.at("/entity/type").asString()))
            .extracting(event -> event.at("/state/to").asString())
            .containsExactly("BROKEN", "CORRECT");
        assertThat(transitions).filteredOn(event -> "readiness".equals(event.at("/entity/type").asString()))
            .extracting(event -> event.at("/state/to").asString())
            .containsExactly("REFUSING_TRAFFIC", "ACCEPTING_TRAFFIC");
    }

    @Test
    void databaseFailureRemovesReadinessWithoutFailingLiveness(CapturedOutput output) throws Exception {
        var database = healthContributors.unregisterContributor("db");
        var databaseChecks = new AtomicInteger();
        healthContributors.registerContributor("db", (HealthIndicator) () -> {
            databaseChecks.incrementAndGet();
            return Health.down().build();
        });
        try {
            mvc.perform(get("/actuator/health")).andExpect(status().isOk());
            mvc.perform(head("/actuator/health")).andExpect(status().isOk());
            mvc.perform(get("/actuator/health/liveness")).andExpect(status().isOk());
            mvc.perform(get("/actuator/health/readiness")).andExpect(status().isUnauthorized());
            assertThat(databaseChecks).hasValue(0);
            mvc.perform(get("/actuator/health/readiness").header("Authorization", CREDENTIAL))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.status").value("DOWN"));
            mvc.perform(get("/actuator/health/readiness").header("Authorization", CREDENTIAL))
                .andExpect(status().isServiceUnavailable());
            assertThat(databaseChecks).hasValue(2);
            assertThat(StructuredEvents.named(output, AVAILABILITY_EVENT))
                .filteredOn(event -> "readiness_probe".equals(event.at("/entity/type").asString()))
                .singleElement()
                .satisfies(event -> assertThat(event.at("/state/to").asString()).isEqualTo("UNAVAILABLE"));
        } finally {
            healthContributors.unregisterContributor("db");
            healthContributors.registerContributor("db", database);
        }
        mvc.perform(get("/actuator/health/readiness").header("Authorization", CREDENTIAL)).andExpect(status().isOk());
        assertThat(StructuredEvents.named(output, AVAILABILITY_EVENT))
            .filteredOn(event -> "readiness_probe".equals(event.at("/entity/type").asString()))
            .last()
            .satisfies(event -> {
                assertThat(event.at("/state/from").asString()).isEqualTo("UNAVAILABLE");
                assertThat(event.at("/state/to").asString()).isEqualTo("UP");
            });
    }

    @Test
    @WithMockUser(authorities = "LEARNER")
    void learnerAuthorityDoesNotGrantOperationalAccess() throws Exception {
        mvc.perform(get("/actuator/health/readiness")).andExpect(status().isForbidden());
        mvc.perform(get("/actuator/metrics")).andExpect(status().isForbidden());
    }

    @Test
    void healthIsOpenAndShowsOnlyTheStatus() throws Exception {
        mvc.perform(get("/actuator/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"))
            .andExpect(jsonPath("$.components").doesNotExist());
    }

    @Test
    void healthAnswersHeadRequests() throws Exception {
        // Some uptime monitors send HEAD instead of GET.
        mvc.perform(head("/actuator/health")).andExpect(status().isOk());
    }

    @Test
    void readinessHasDatabaseCheck() {
        assertThat(healthContributors.getContributor("db")).isNotNull();
    }

    @Test
    void livenessIsPublicAndDiagnosticsUseTheOperatorCredential() throws Exception {
        mvc.perform(get("/actuator/health/liveness"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"));
        mvc.perform(get("/actuator/health/readiness").header("Authorization", CREDENTIAL))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"));
        mvc.perform(get("/actuator/metrics")).andExpect(status().isUnauthorized());
        mvc.perform(get("/actuator/metrics").header("Authorization", "Bearer wrong"))
            .andExpect(status().isUnauthorized());
        mvc.perform(
            get("/actuator/metrics")
                .header("Authorization", "Bearer test-only-operations-token-at-least-32-characters"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.names").isArray());
        mvc.perform(
            post("/actuator/metrics")
                .header("Authorization", "Bearer test-only-operations-token-at-least-32-characters"))
            .andExpect(status().isForbidden());
    }

    @Test
    void requestMetricsRemainWithoutSpringSecurityObservations() throws Exception {
        mvc.perform(get("/actuator/health/liveness")).andExpect(status().isOk());
        mvc.perform(get("/actuator/metrics/http.server.requests").header("Authorization", CREDENTIAL))
            .andExpect(status().isOk());
        for (String name : new String[] {"spring.security.filterchains", "spring.security.authorizations"}) {
            mvc.perform(get("/actuator/metrics/" + name).header("Authorization", CREDENTIAL))
                .andExpect(status().isNotFound());
        }
    }

    @Test
    void metricsCredentialDoesNotAuthorizeOtherHttpMethods() throws Exception {
        String credential = "Bearer test-only-operations-token-at-least-32-characters";
        mvc.perform(head("/actuator/metrics").header("Authorization", credential)).andExpect(status().isUnauthorized());
        mvc.perform(post("/actuator/metrics").with(csrf()).header("Authorization", credential))
            .andExpect(status().isUnauthorized());
    }

}
