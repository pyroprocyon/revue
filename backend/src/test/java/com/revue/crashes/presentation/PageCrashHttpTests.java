package com.revue.crashes.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.crashes.application.CrashCounter;
import com.revue.identity.AccountFixtures;
import com.zaxxer.hikari.HikariDataSource;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = {"revue.content.publish=false", "revue.daily-totals.look-every=PT0.1S",
    "revue.daily-totals.longest-wait=PT6H"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PageCrashHttpTests {
    private static final String PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 "
        + "(KHTML, like Gecko) Mobile/23B85";
    private static final String BUILD = "0123456789abcdef";
    private static final Duration DEADLINE = Duration.ofSeconds(10);

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private CrashCounter counter;
    @Autowired
    private HikariDataSource dataSource;

    @BeforeEach
    void startWithoutCrashes() {
        counter.takeWaiting();
        jdbc.update("delete from page_crash_totals");
    }

    @Test
    void crashesWaitWhileTheDatabaseSleepsAndAreSavedOnceSomethingElseWakesIt(CapturedOutput output) throws Exception {
        letTheDatabaseSleep();
        for (String page : List.of("today", "today", "notFound")) {
            mvc.perform(crash(page, BUILD))
                .andExpect(status().isNoContent())
                .andExpect(cookie().doesNotExist("SESSION"))
                .andExpect(cookie().doesNotExist("XSRF-TOKEN"));
        }
        await().during(Duration.ofSeconds(1))
            .atMost(DEADLINE)
            .until(() -> dataSource.getHikariPoolMXBean().getTotalConnections() == 0);

        assertSavedAfterWake("notFound " + BUILD + " 1", "today " + BUILD + " 2");

        letTheDatabaseSleep();
        mvc.perform(crash("today", BUILD)).andExpect(status().isNoContent());
        assertSavedAfterWake("notFound " + BUILD + " 1", "today " + BUILD + " 3");
        assertThat(StructuredEvents.named(output, "page_crash.totals_saved")).hasSize(2);
    }

    @Test
    void learnersCountLikeVisitors() throws Exception {
        var session = AccountFixtures.signedIn(mvc);

        mvc.perform(crash("today", BUILD).cookie(session)).andExpect(status().isNoContent());

        await().atMost(DEADLINE).untilAsserted(() -> assertThat(totals()).containsExactly("today " + BUILD + " 1"));
    }

    @ParameterizedTest
    @CsvSource({"/today, 0123456789abcdef", "unknown, 0123456789abcdef", "'', 0123456789abcdef", "today, unknown",
        "today, 0123456789ABCDEF", "today, 0123456789abcdef0", "today, 0123456789abcde"})
    void refusesAnythingButKnownPagesAndRealBuildIds(String page, String build) throws Exception {
        mvc.perform(crash(page, build)).andExpect(status().isBadRequest());

        assertThat(counter.hasWaiting()).isFalse();
    }

    @Test
    void leavesOutOtherSitesAndCrawlers() throws Exception {
        letTheDatabaseSleep();
        mvc.perform(crash("today", BUILD).header("Sec-Fetch-Site", "cross-site")).andExpect(status().isNoContent());
        mvc.perform(report("today", BUILD).header("User-Agent", "Mozilla/5.0 (compatible; Googlebot/2.1)"))
            .andExpect(status().isNoContent());

        assertThat(counter.hasWaiting()).isFalse();
    }

    private void letTheDatabaseSleep() {
        await().atMost(DEADLINE).until(() -> {
            dataSource.getHikariPoolMXBean().softEvictConnections();
            return dataSource.getHikariPoolMXBean().getTotalConnections() == 0;
        });
        await().during(Duration.ofMillis(300))
            .atMost(DEADLINE)
            .until(() -> dataSource.getHikariPoolMXBean().getTotalConnections() == 0);
    }

    /** Reading the totals is what wakes the database. */
    private void assertSavedAfterWake(String... expected) {
        await().atMost(DEADLINE).untilAsserted(() -> assertThat(totals()).containsExactly(expected));
    }

    private static MockHttpServletRequestBuilder crash(String page, String build) {
        return report(page, build).header("User-Agent", PHONE);
    }

    private static MockHttpServletRequestBuilder report(String page, String build) {
        return post("/api/v1/page-crashes").contentType("application/x-www-form-urlencoded")
            .param("page", page)
            .param("build", build);
    }

    private List<String> totals() {
        return jdbc.queryForList(
            "select concat_ws(' ', page, build, total) from page_crash_totals order by page",
            String.class);
    }
}
