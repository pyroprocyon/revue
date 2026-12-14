package com.revue.content.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.content.application.ContentLoader;
import com.revue.content.domain.CardDefinition;
import com.revue.content.domain.SetDefinition;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import javax.sql.DataSource;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DelegatingDataSource;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.node.BooleanNode;

/**
 * A signed-out student who opens a shared reviewer link reaches the trial's last card without a database read, so the
 * visit can't wake Neon. The database refuses every connection the visit's own requests ask for, while the app's
 * background jobs keep theirs. Once the copy is an hour old, a visit still gets the old copy at once and the refresh
 * runs on its own thread.
 */
@SpringBootTest(properties = {"revue.content.publish=false", "revue.public-reviewers.copy-lifetime=PT1H"})
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, SignedOutReviewerVisitsTests.DatabaseSwitch.class})
@ExtendWith(OutputCaptureExtension.class)
class SignedOutReviewerVisitsTests {

    private static final String KEY = "philippine-history";

    private static final String TITLE = "Philippine History";

    private static final String TRIAL = "/api/v1/public-sets/" + KEY + "/demo-cards";

    private static final String ONBOARDING = "/api/v1/public-sets/catalog/onboarding";

    private static final String REFRESH_EVENT = "catalog.copy_refresh";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ContentLoader loader;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private AdjustableClock clock;

    @Test
    void reviewerPagesTrialsAndTheOnboardingListNeverWaitForTheDatabaseOnceCopied(CapturedOutput output)
        throws Exception {
        loader.load(List.of(reviewer()));
        long id = jdbc.queryForObject("select id from sets where set_key = ?", Long.class, KEY);
        String shareCode = Long.toString(id, 36);
        String sharedLink = "/s/" + shareCode;
        var database = (RefusingDataSource) dataSource;
        database.refuseConnectionsFrom(Thread.currentThread());
        try {
            mvc.perform(get(sharedLink)).andExpect(status().isServiceUnavailable());
        } finally {
            database.acceptAllConnections();
        }
        assertThat(StructuredEvents.named(output, REFRESH_EVENT)).singleElement().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("failure");
            assertThat(event.at("/catalog/old_copy_served")).isEqualTo(BooleanNode.FALSE);
        });
        mvc.perform(get(sharedLink)).andExpect(status().isOk());

        database.refuseConnectionsFrom(Thread.currentThread());
        try {
            mvc.perform(get(sharedLink)).andExpect(status().isOk()).andExpect(content().string(containsString(TITLE)));
            mvc.perform(get("/sets/" + KEY)).andExpect(status().isOk());
            String etag = mvc.perform(get(TRIAL).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cards.length()").value(5))
                .andReturn()
                .getResponse()
                .getHeader(HttpHeaders.ETAG);
            mvc.perform(get(TRIAL).accept(MediaType.APPLICATION_JSON).header(HttpHeaders.IF_NONE_MATCH, etag))
                .andExpect(status().isNotModified());
            mvc.perform(get("/api/v1/public-sets/share/" + shareCode + "/summary")).andExpect(status().isOk());
            mvc.perform(get("/sitemap.xml"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("/sets/" + KEY)));
            mvc.perform(get("/api/v1/auth/session"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.signedIn").value(false));
            mvc.perform(get("/s/zzzzzz")).andExpect(status().isNotFound());
            mvc.perform(get(ONBOARDING)).andExpect(status().isOk());
            assertThat(database.refusedConnections()).isZero();
        } finally {
            database.acceptAllConnections();
        }

        anHourLaterVisitsGetTheOldCopyWhileItRefreshes(output, sharedLink, id);
    }

    private void anHourLaterVisitsGetTheOldCopyWhileItRefreshes(CapturedOutput output, String sharedLink, long id)
        throws Exception {
        var database = (RefusingDataSource) dataSource;
        clock.advance(Duration.ofHours(1));
        database.refuseEveryConnection();
        try {
            mvc.perform(get(sharedLink)).andExpect(status().isOk()).andExpect(content().string(containsString(TITLE)));
            mvc.perform(get(TRIAL)).andExpect(status().isOk());
            mvc.perform(get(ONBOARDING)).andExpect(status().isOk());
            await().atMost(Duration.ofSeconds(10)).until(() -> refreshes(output) == 3);
            assertThat(database.refusedConnections()).isEqualTo(1);
        } finally {
            database.acceptAllConnections();
        }
        assertThat(StructuredEvents.named(output, REFRESH_EVENT)).last().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("failure");
            assertThat(event.at("/event/reason").asString()).isEqualTo("CannotGetJdbcConnectionException");
            assertThat(event.at("/catalog/old_copy_served")).isEqualTo(BooleanNode.TRUE);
            assertThat(event.at("/event/duration").asLong()).isPositive();
        });

        jdbc.update("update sets set title = 'Philippine History, revised' where id = ?", id);
        clock.advance(Duration.ofMinutes(1));

        mvc.perform(get(sharedLink)).andExpect(content().string(not(containsString("revised"))));
        await().atMost(Duration.ofSeconds(10))
            .untilAsserted(
                () -> mvc.perform(get(sharedLink))
                    .andExpect(content().string(containsString("Philippine History, revised"))));
        assertThat(StructuredEvents.named(output, REFRESH_EVENT))
            .extracting(event -> event.at("/event/outcome").asString())
            .containsExactly("failure", "success", "failure", "success");
    }

    private static int refreshes(CapturedOutput output) {
        return StructuredEvents.named(output, REFRESH_EVENT).size();
    }

    private static SetDefinition reviewer() {
        var cards = IntStream.rangeClosed(1, 6)
            .mapToObj(
                number -> new CardDefinition(
                    "history-" + number,
                    "Question " + number + "?",
                    "Answer " + number,
                    null,
                    null,
                    "Revue test source"))
            .toList();
        return new SetDefinition(KEY + ".yaml", KEY, TITLE, "Five moments.", "Revue", "History", cards);
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class DatabaseSwitch {

        @Bean
        @Primary
        AdjustableClock adjustableClock() {
            return new AdjustableClock();
        }

        @Bean
        static BeanPostProcessor refusingDataSource() {
            return new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String beanName) {
                    return bean instanceof DataSource source && !(bean instanceof RefusingDataSource)
                        ? new RefusingDataSource(source)
                        : bean;
                }
            };
        }
    }

    static final class RefusingDataSource extends DelegatingDataSource {

        private final AtomicInteger refused = new AtomicInteger();

        private volatile @Nullable Thread refusedThread;

        private volatile boolean refusingEveryConnection;

        RefusingDataSource(DataSource target) {
            super(target);
        }

        void refuseConnectionsFrom(Thread thread) {
            refused.set(0);
            refusedThread = thread;
        }

        void refuseEveryConnection() {
            refused.set(0);
            refusingEveryConnection = true;
        }

        void acceptAllConnections() {
            refusedThread = null;
            refusingEveryConnection = false;
        }

        int refusedConnections() {
            return refused.get();
        }

        @Override
        public Connection getConnection() throws SQLException {
            refuseFromTheTestThread();
            return super.getConnection();
        }

        @Override
        public Connection getConnection(String username, String password) throws SQLException {
            refuseFromTheTestThread();
            return super.getConnection(username, password);
        }

        private void refuseFromTheTestThread() throws SQLException {
            if (refusingEveryConnection || Thread.currentThread() == refusedThread) {
                refused.incrementAndGet();
                throw new SQLException("The test refuses this connection", "08001");
            }
        }
    }

    static final class AdjustableClock extends Clock {

        private volatile Instant now = Instant.now();

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
