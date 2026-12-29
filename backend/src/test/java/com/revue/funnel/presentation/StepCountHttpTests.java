package com.revue.funnel.presentation;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.funnel.application.FunnelCounter;
import com.revue.identity.AccountBrowser;
import com.zaxxer.hikari.HikariDataSource;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = {"revue.content.publish=false", "revue.daily-totals.look-every=PT0.1S",
    "revue.daily-totals.longest-wait=PT6H"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class StepCountHttpTests {
    private static final String PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 "
        + "(KHTML, like Gecko) Mobile/23B85";
    private static final Duration DEADLINE = Duration.ofSeconds(10);

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private FunnelCounter counter;
    @Autowired
    private HikariDataSource dataSource;

    private String reviewer;

    @BeforeEach
    void setUp() {
        await().atMost(DEADLINE).until(() -> !counter.hasWaiting());
        jdbc.update("delete from funnel_totals");
        jdbc.update("delete from link_tags where tag <> 'share'");
        reviewer = "reviewer-" + UUID.randomUUID();
        jdbc.update("""
            insert into sets(set_key, title, description, publisher_name, subject, created_at, updated_at)
            values (?, 'Human body', 'Description', 'Publisher', 'Biology', now(), now())
            """, reviewer);
    }

    @Test
    void countsOpenNoConnectionUntilSomeoneSignsUp() throws Exception {
        jdbc.update("insert into link_tags values ('fb-bio')");
        dataSource.getHikariPoolMXBean().softEvictConnections();
        await().atMost(DEADLINE).until(() -> dataSource.getHikariPoolMXBean().getTotalConnections() == 0);

        for (String step : List.of("open", "trial_start", "trial_finish")) {
            mvc.perform(report(step, "fb-bio").header("User-Agent", PHONE))
                .andExpect(status().isNoContent())
                .andExpect(cookie().doesNotExist("SESSION"))
                .andExpect(cookie().doesNotExist("XSRF-TOKEN"));
        }
        await().during(Duration.ofSeconds(1))
            .atMost(DEADLINE)
            .until(() -> dataSource.getHikariPoolMXBean().getTotalConnections() == 0);

        signUp("fb-bio", reviewer);

        await().atMost(DEADLINE)
            .untilAsserted(
                () -> assertThat(totals()).containsExactly(
                    "open " + reviewer + " fb-bio 1",
                    "signup " + reviewer + " fb-bio 1",
                    "trial_finish " + reviewer + " fb-bio 1",
                    "trial_start " + reviewer + " fb-bio 1"));
    }

    @Test
    void newTagWorksAtOnceAndUnlistedTagsShareOneRow() throws Exception {
        mvc.perform(report("open", "fb-new").header("User-Agent", PHONE)).andExpect(status().isNoContent());
        mvc.perform(report("open", "made-up").header("User-Agent", PHONE)).andExpect(status().isNoContent());
        mvc.perform(report("open", "made-up-too").header("User-Agent", PHONE)).andExpect(status().isNoContent());
        jdbc.update("insert into link_tags values ('fb-new')");

        signUp(null, "no-such-reviewer");

        await().atMost(DEADLINE)
            .untilAsserted(
                () -> assertThat(totals()).containsExactly(
                    "open " + reviewer + " fb-new 1",
                    "open " + reviewer + " unknown 2",
                    "signup  none 1"));
    }

    @Test
    void laterSavesAddToTheSameRow() throws Exception {
        signUp("share", reviewer);
        await().atMost(DEADLINE)
            .untilAsserted(() -> assertThat(totals()).containsExactly("signup " + reviewer + " share 1"));

        signUp("share", reviewer);

        await().atMost(DEADLINE)
            .untilAsserted(() -> assertThat(totals()).containsExactly("signup " + reviewer + " share 2"));
    }

    @Test
    void oddLinkNeverRefusesSignup(CapturedOutput output) throws Exception {
        signUp("x".repeat(4_000), "\0'; drop table users");

        await().atMost(DEADLINE).untilAsserted(() -> assertThat(totals()).containsExactly("signup  unknown 1"));
        assertThat(StructuredEvents.named(output, "account.created")).singleElement()
            .satisfies(event -> assertThat(event.toString()).doesNotContain("xxxx", "drop table"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"",
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://google.com/bot.html)",
        "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/150.0.0.0"})
    void leavesOutAutomatedBrowsers(String userAgent) throws Exception {
        mvc.perform(report("open", null).header("User-Agent", userAgent)).andExpect(status().isNoContent());

        assertThat(counter.hasWaiting()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {PHONE,
        PHONE + " [FBAN/MessengerForiOS;FBAV/540.0.0.30.109;FBBV/1;FBDV/iPhone14,2;FBMD/iPhone;FBSN/iOS]",
        "Mozilla/5.0 (Linux; Android 14; CUBOT KINGKONG STAR Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Version/4.0 Chrome/150.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/540.0.0.30.109;]"})
    void countsPhonesAndMessengersOwnBrowser(String userAgent) throws Exception {
        mvc.perform(report("open", null).header("User-Agent", userAgent).header("Sec-Fetch-Site", "same-origin"))
            .andExpect(status().isNoContent());

        assertThat(counter.takeWaiting()).hasSize(1);
    }

    @Test
    void leavesOutOtherSitesAndRefusesReportedSignups() throws Exception {
        mvc.perform(report("open", null).header("User-Agent", PHONE).header("Sec-Fetch-Site", "cross-site"))
            .andExpect(status().isNoContent());
        mvc.perform(report("signup", null).header("User-Agent", PHONE)).andExpect(status().isBadRequest());

        assertThat(counter.hasWaiting()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"none", "unknown", "FB-Bio", "fb bio", "-fb", ""})
    void refusesTagsThatCouldNeverBeCounted(String tag) {
        assertThatThrownBy(() -> jdbc.update("insert into link_tags values (?)", tag))
            .isInstanceOf(DataIntegrityViolationException.class);
    }

    private MockHttpServletRequestBuilder report(String step, String tag) {
        var request = post("/api/v1/step-counts").contentType("application/x-www-form-urlencoded")
            .param("step", step)
            .param("reviewer", reviewer);
        return tag == null ? request : request.param("from", tag);
    }

    private void signUp(String tag, String lastReviewer) throws Exception {
        var browser = new AccountBrowser(mvc);
        browser.invite();
        var request = AccountBrowser.signup("u" + UUID.randomUUID().toString().substring(0, 12), PASSWORD)
            .param("reviewer", lastReviewer);
        if (tag != null) {
            request.param("from", tag);
        }
        assertThat(browser.send(request).getResponse().getStatus()).isEqualTo(200);
    }

    private List<String> totals() {
        return jdbc.queryForList(
            "select concat_ws(' ', step, reviewer, tag, total) from funnel_totals order by step, reviewer, tag",
            String.class);
    }
}
