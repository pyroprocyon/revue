package com.revue.platform.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.sql.SQLTransientConnectionException;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.test.web.servlet.MockMvc;

/**
 * A signed-in learner's page request and a form's token request start the database connection the next API call needs,
 * and no other request does, so crawlers and visitors to public pages leave a paused database paused.
 */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class DatabaseWakeTests {

    private static final String WAKE_EVENT = "service.database_wake";
    private static final Duration LONGER_THAN_A_LOCAL_CONNECTION_TAKES = Duration.ofSeconds(1);
    private static final Duration CONNECTION_DEADLINE = Duration.ofSeconds(10);

    @Autowired
    private MockMvc mvc;

    @Autowired
    private HikariDataSource dataSource;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private CookieSerializer sessionCookies;

    @BeforeEach
    void emptyThePool() {
        dataSource.getHikariPoolMXBean().softEvictConnections();
        await().atMost(CONNECTION_DEADLINE).until(() -> openConnections() == 0);
    }

    @Test
    void pageRequestWithSessionCookieOpensOneConnection(CapturedOutput output) throws Exception {
        mvc.perform(get("/today").accept(MediaType.TEXT_HTML).cookie(sessionCookie())).andExpect(status().isOk());

        await().atMost(CONNECTION_DEADLINE).until(() -> openConnections() > 0);
        await().atMost(CONNECTION_DEADLINE).until(() -> !StructuredEvents.named(output, WAKE_EVENT).isEmpty());
        var event = StructuredEvents.named(output, WAKE_EVENT).getLast();
        assertThat(event.at("/event/outcome").asString()).isEqualTo("success");
        assertThat(event.at("/event/duration").asLong()).isPositive();
    }

    @Test
    void signedOutFormTokenRequestOpensOneConnection() throws Exception {
        mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk());

        await().atMost(CONNECTION_DEADLINE).until(() -> openConnections() > 0);
    }

    @Test
    void pageRequestWithoutSessionCookieOpensNoConnection() throws Exception {
        mvc.perform(get("/today").accept(MediaType.TEXT_HTML)).andExpect(status().isOk());

        await().during(LONGER_THAN_A_LOCAL_CONNECTION_TAKES)
            .atMost(CONNECTION_DEADLINE)
            .until(() -> openConnections() == 0);
    }

    @Test
    void signedOutSessionCheckOpensNoConnection() throws Exception {
        mvc.perform(get("/api/v1/auth/session")).andExpect(status().isOk());

        await().during(LONGER_THAN_A_LOCAL_CONNECTION_TAKES)
            .atMost(CONNECTION_DEADLINE)
            .until(() -> openConnections() == 0);
    }

    @Test
    void requestOtherThanPageNavigationOpensNoConnection() throws Exception {
        mvc.perform(get("/today").accept(MediaType.ALL).cookie(sessionCookie())).andExpect(status().isOk());

        await().during(LONGER_THAN_A_LOCAL_CONNECTION_TAKES)
            .atMost(CONNECTION_DEADLINE)
            .until(() -> openConnections() == 0);
    }

    @Test
    void pageRequestOpensNothingWhileThePoolHoldsOneConnection(CapturedOutput output) throws Exception {
        jdbc.queryForObject("select 1", Integer.class);
        assertThat(openConnections()).isPositive();
        int earlierEvents = StructuredEvents.named(output, WAKE_EVENT).size();

        mvc.perform(get("/today").accept(MediaType.TEXT_HTML).cookie(sessionCookie())).andExpect(status().isOk());

        await().during(LONGER_THAN_A_LOCAL_CONNECTION_TAKES)
            .atMost(CONNECTION_DEADLINE)
            .until(() -> StructuredEvents.named(output, WAKE_EVENT).size() == earlierEvents);
    }

    @Test
    void failedOpeningLeavesThePageServedAndLaterPageRequestsTryAgain() throws Exception {
        var unreachable = mock(HikariDataSource.class);
        when(unreachable.unwrap(HikariDataSource.class)).thenReturn(unreachable);
        when(unreachable.getConnection()).thenThrow(new SQLTransientConnectionException("no connection"));
        var wake = new DatabaseWake(unreachable, sessionCookies);

        assertThat(pageIsServedThrough(wake)).isTrue();
        verify(unreachable, timeout(CONNECTION_DEADLINE.toMillis())).getConnection();

        await().atMost(CONNECTION_DEADLINE).untilAsserted(() -> {
            assertThat(pageIsServedThrough(wake)).isTrue();
            verify(unreachable, atLeast(2)).getConnection();
        });
    }

    private static boolean pageIsServedThrough(DatabaseWake wake) throws Exception {
        var request = new MockHttpServletRequest("GET", "/today");
        request.addHeader(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE);
        request.setCookies(sessionCookie());
        var chain = new MockFilterChain();
        wake.doFilter(request, new MockHttpServletResponse(), chain);
        return chain.getRequest() == request;
    }

    private int openConnections() {
        return dataSource.getHikariPoolMXBean().getTotalConnections();
    }

    private static Cookie sessionCookie() {
        String unknownSessionId = UUID.randomUUID().toString();
        return new Cookie(
            "SESSION",
            Base64.getEncoder().encodeToString(unknownSessionId.getBytes(StandardCharsets.UTF_8)));
    }
}
