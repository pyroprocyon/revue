package com.revue.identity.application;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static com.revue.identity.EmailLearner.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.EmailLearner;
import com.revue.identity.LockedOutBrowser;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/** The app without an API key, as it runs today and after the key is removed to turn email off. */
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = {"revue.content.publish=false", "revue.email.api-key="})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RecoveryEmailTurnedOffTests {
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void codesAreRefusedAndTheNewestOneStays(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String waiting = ana.address("waiting");
        UUID code = codeMadeWhileEmailWasOn(ana, waiting);

        for (var refused : List.of(
            ana.propose(ana.address("other")),
            ana.propose("wrongpass", "not an address"),
            ana.proposeWithoutPassword(ana.address("other")),
            ana.resend(),
            ana.confirm("12345678"))) {
            assertThat(refused.getStatus()).isEqualTo(503);
            assertThat(json(refused).get("type").asString()).isEqualTo("/problems/email-unavailable");
        }

        assertThat(jdbc.queryForMap("select consumed_at, failed_attempts from auth_challenges where id = ?", code))
            .containsEntry("consumed_at", null)
            .containsEntry("failed_attempts", 0);
        var state = json(ana.send(get("/api/v1/me/email")));
        assertThat(state.get("available").asBoolean()).isFalse();
        assertThat(state.get("waiting").asString()).isEqualTo(waiting);
        assertThat(StructuredEvents.named(output, "account.email_proposal")).hasSize(3).allSatisfy(event -> {
            assertThat(event.at("/event/outcome").asString()).isEqualTo("rejected");
            assertThat(event.at("/event/reason").asString()).isEqualTo("email_unavailable");
        });
    }

    @Test
    void resetIsRefusedForEveryName(CapturedOutput output) throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        jdbc.update(
            "update users set email = ?, email_verified_at = now() where username = ?",
            ana.address("verified"),
            ana.name);
        var guest = new LockedOutBrowser(mvc);

        var answers = new HashSet<String>();
        for (String name : List.of(ana.name, ana.address("verified"), "nobody-has-this", "")) {
            var asked = guest.askForCode(name);
            assertThat(asked.getStatus()).isEqualTo(503);
            assertThat(json(asked).get("type").asString()).isEqualTo("/problems/email-unavailable");
            answers.add(asked.getContentAsString());
            var confirmed = guest.confirm(name, "12345678", "short");
            assertThat(confirmed.getStatus()).isEqualTo(503);
            answers.add(confirmed.getContentAsString().replace("/password-reset/confirm", "/password-reset"));
        }

        assertThat(answers).hasSize(1);
        assertThat(StructuredEvents.named(output, "account.password_reset_request")).hasSize(4)
            .allSatisfy(event -> assertThat(event.at("/event/reason").asString()).isEqualTo("email_unavailable"));
    }

    @Test
    void learnerCanStillCancelRemoveAndChangeThePassword() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        String verified = ana.address("verified");
        jdbc.update("update users set email = ?, email_verified_at = now() where username = ?", verified, ana.name);
        codeMadeWhileEmailWasOn(ana, ana.address("waiting"));

        assertThat(ana.cancel().getStatus()).isEqualTo(204);
        assertThat(ana.state()).isEqualTo(verified + "/none");
        assertThat(ana.remove(PASSWORD).getStatus()).isEqualTo(204);
        assertThat(ana.state()).isEqualTo("none/none");
        jdbc.update("update users set email = ?, email_verified_at = now() where username = ?", verified, ana.name);
        assertThat(ana.changePassword("sampaguita garland").getStatus()).isEqualTo(204);
        assertThat(ana.state()).isEqualTo(verified + "/none");
    }

    private UUID codeMadeWhileEmailWasOn(EmailLearner learner, String address) {
        return jdbc.queryForObject("""
            insert into auth_challenges
                (id, user_id, purpose, email, token_hash, credential_version, created_at, expires_at)
            select gen_random_uuid(), id, 'VERIFY_EMAIL', ?, encode(sha256(id::text::bytea), 'hex'),
                credential_version, now(), now() + interval '1 day'
            from users where username = ?
            returning id
            """, UUID.class, address, learner.name);
    }
}
