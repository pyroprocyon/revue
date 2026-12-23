package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.EmailLearner.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.TestcontainersConfiguration;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.FakeResend;
import com.revue.identity.LockedOutBrowser;
import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class EmailSignInHttpTests {
    private static final Duration MORE_THAN_A_MINUTE = Duration.ofSeconds(61);
    private static final int TRIES_FOR_EACH_NAME = 10;

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private FakeResend resend;
    @Autowired
    private AdjustableClock clock;

    private LockedOutBrowser guest;

    @BeforeEach
    void startWithoutCodesOrTries() throws Exception {
        jdbc.update("delete from auth_challenges");
        jdbc.update("delete from authentication_attempts");
        clock.startNextDayAtTenUtc();
        guest = new LockedOutBrowser(mvc);
    }

    @Test
    void verifiedEmailSignsInHoweverItIsTyped() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "first");

        var answer = guest.signIn("  " + address.toUpperCase() + " ", PASSWORD);

        assertThat(answer.getStatus()).isEqualTo(200);
        assertThat(json(answer).get("username").asString()).isEqualTo(ana.name);
        assertThat(guest.signIn(ana.name, PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void onlyTheConfirmedAddressWorksAndEveryFailureLooksTheSame() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String unknown = refusal(ana.address("nobody"), PASSWORD);

        assertThat(ana.propose(ana.address("first")).getStatus()).isEqualTo(202);
        assertThat(refusal(ana.address("first"), PASSWORD)).as("a waiting address").isEqualTo(unknown);
        assertThat(ana.confirm(resend.awaitEmail(ana.address("first"), 1).code()).getStatus()).isEqualTo(200);
        assertThat(refusal(ana.address("first"), "wrong password")).as("a wrong password").isEqualTo(unknown);
        assertThat(refusal(ana.name, "wrong password")).as("a wrong password with the username").isEqualTo(unknown);

        clock.advance(MORE_THAN_A_MINUTE);
        verified(ana, "second");
        assertThat(refusal(ana.address("first"), PASSWORD)).as("a replaced address").isEqualTo(unknown);
        assertThat(guest.signIn(ana.address("second"), PASSWORD).getStatus()).isEqualTo(200);
        assertThat(ana.remove(PASSWORD).getStatus()).isEqualTo(204);
        assertThat(refusal(ana.address("second"), PASSWORD)).as("a removed address").isEqualTo(unknown);
        assertThat(refusal("not a name", PASSWORD)).as("text that is no name").isEqualTo(unknown);
        assertThat(json(guest.signIn(ana.name, "wrong password")).get("detail").asString())
            .isEqualTo("Username, email or password is incorrect");
    }

    @Test
    void triesAreCountedForEachTypedNameEvenWhenNobodyHasIt() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "first");
        for (String name : new String[] {address, ana.address("nobody")}) {
            for (int tries = 0; tries < TRIES_FOR_EACH_NAME; tries++) {
                assertThat(guest.signIn(name, "wrong password").getStatus()).isEqualTo(401);
            }
            assertThat(guest.signIn(name.toUpperCase(), PASSWORD).getStatus()).as(name).isEqualTo(429);
        }
        assertThat(guest.signIn(ana.name, PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void accountWaitingForDeletionTellsOnlyItsOwnerWhichAccountItIs() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "first");
        assertThat(ana.requestDeletion().getStatus()).isEqualTo(202);

        assertThat(guest.signIn(address, "wrong password").getStatus()).isEqualTo(401);
        var answer = guest.signIn(address, PASSWORD);

        assertThat(answer.getStatus()).isEqualTo(409);
        assertThat(json(answer).get("type").asString()).isEqualTo("/problems/account-deletion-pending");
        assertThat(json(answer).get("username").asString()).isEqualTo(ana.name);
        assertThat(guest.send(get("/api/v1/me")).getStatus()).isEqualTo(401);
        assertThat(guest.send(post("/api/v1/auth/deletion/cancel")).getStatus()).isEqualTo(200);
    }

    @Test
    void suspendedAccountStaysClosedToItsEmail() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String address = verified(ana, "first");
        jdbc.update("update users set suspended_at = now() where username = ?", ana.name);

        assertThat(refusal(address, PASSWORD)).isEqualTo(refusal(ana.address("nobody"), PASSWORD));
    }

    private String verified(EmailLearner learner, String label) throws Exception {
        String address = learner.address(label);
        assertThat(learner.propose(address).getStatus()).isEqualTo(202);
        assertThat(learner.confirm(resend.awaitEmail(address, 1).code()).getStatus()).isEqualTo(200);
        return address;
    }

    private String refusal(String name, String password) throws Exception {
        MockHttpServletResponse answer = guest.signIn(name, password);
        assertThat(answer.getStatus()).as(name).isEqualTo(401);
        return answer.getContentAsString();
    }
}
