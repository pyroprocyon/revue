package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.EmailLearner.json;
import static org.assertj.core.api.Assertions.assertThat;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.AccountBrowser;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import java.time.Duration;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;

/** The browser that just created an account adds its first recovery email without the password. Nobody else can. */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class SignupProofHttpTests {
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private FakeResend resend;
    @Autowired
    private AdjustableClock clock;

    @BeforeEach
    void startWithoutCodes() {
        jdbc.update("delete from auth_challenges");
        clock.startNextDayAtTenUtc();
    }

    @Test
    void newAccountAddsAndCorrectsItsFirstAddressWithoutThePassword() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");

        assertThat(ana.proposeWithoutPassword(ana.address("mistyped")).getStatus()).isEqualTo(202);
        assertThat(ana.proposeWithoutPassword(address).getStatus()).isEqualTo(202);

        assertThat(ana.state()).isEqualTo("none/" + address);
        assertThat(ana.confirm(resend.awaitEmail(address, 1).code()).getStatus()).isEqualTo(200);
        assertThat(ana.state()).isEqualTo(address + "/none");
    }

    @Test
    void proofEndsTenMinutesAfterSignup(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        clock.advance(Duration.ofMinutes(10).minusSeconds(1));
        assertThat(ana.proposeWithoutPassword(ana.address("in-time")).getStatus()).isEqualTo(202);

        clock.advance(Duration.ofSeconds(1));

        assertPasswordRequired(ana.proposeWithoutPassword(ana.address("late")));
        assertThat(ana.state()).isEqualTo("none/" + ana.address("in-time"));
        assertThat(StructuredEvents.named(output, "account.email_proposal")).last().satisfies(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("rejected");
            assertThat(event.at("/event/reason").asString()).isEqualTo("password_required");
        });
        assertThat(ana.propose(ana.address("late")).getStatus()).isEqualTo(202);
    }

    @Test
    void ordinarySignInNeverGivesOne() throws Exception {
        var ana = EmailLearner.signedUp(mvc);

        assertPasswordRequired(ana.onAnotherDevice().proposeWithoutPassword(ana.address("other-device")));

        assertThat(ana.send(AccountBrowser.login(ana.name, PASSWORD)).getStatus()).isEqualTo(200);
        ana.browser.csrf();
        assertPasswordRequired(ana.proposeWithoutPassword(ana.address("same-browser")));
        assertThat(ana.state()).isEqualTo("none/none");
    }

    @Test
    void proofNeverPassesToAnotherAccountInTheSameBrowser() throws Exception {
        var ben = EmailLearner.signedUp(mvc);
        var ana = EmailLearner.signedUp(mvc);

        assertThat(ana.send(AccountBrowser.login(ben.name, PASSWORD)).getStatus()).isEqualTo(200);
        ana.browser.csrf();

        assertPasswordRequired(ana.proposeWithoutPassword(ana.address("ana")));
        assertThat(ben.state()).isEqualTo("none/none");
    }

    @Test
    void passwordChangeEndsIt() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        assertThat(ana.changePassword("sampaguita garland").getStatus()).isEqualTo(204);

        assertPasswordRequired(ana.proposeWithoutPassword(ana.address("ana")));
    }

    @Test
    void verifiedAddressNeedsThePasswordToChange() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = ana.address("ana");
        ana.proposeWithoutPassword(address);
        ana.confirm(resend.awaitEmail(address, 1).code());

        assertPasswordRequired(ana.proposeWithoutPassword(ana.address("new")));
        assertThat(ana.state()).isEqualTo(address + "/none");
    }

    @Test
    void proofCoversOnlyTheAccountAndPasswordItWasMadeFor() {
        var ana = UUID.randomUUID();
        var now = clock.instant();
        var proof = new SignupProof(new AccountSession.Identity(ana, 1), now.plus(SignupProof.LIFETIME));

        assertThat(proof.covers(new AccountSession.Identity(ana, 1), now)).isTrue();
        assertThat(proof.covers(new AccountSession.Identity(ana, 2), now)).isFalse();
        assertThat(proof.covers(new AccountSession.Identity(UUID.randomUUID(), 1), now)).isFalse();
    }

    /** A class of ours in a session would break it for the release that runs beside this one during a deploy. */
    @Test
    void sessionHoldsTheProofInJdkTypes() throws Exception {
        var ana = EmailLearner.signedUp(mvc);

        assertThat(jdbc.queryForObject("""
            select encode(a.attribute_bytes, 'escape')
            from spring_session_attributes a join spring_session s on s.primary_id = a.session_primary_id
            where s.session_id = ? and a.attribute_name like '%.signupProof'
            """, String.class, ana.browser.sessionId())).contains("java.time.Ser").doesNotContain("com.revue");
    }

    private static void assertPasswordRequired(MockHttpServletResponse answer) {
        assertThat(answer.getStatus()).isEqualTo(400);
        assertThat(json(answer).get("type").asString()).isEqualTo("/problems/password-required");
    }
}
