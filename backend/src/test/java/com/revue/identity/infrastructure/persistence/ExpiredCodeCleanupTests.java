package com.revue.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.StructuredEvents;
import com.revue.TestcontainersConfiguration;
import com.revue.identity.EmailLearner;
import com.revue.identity.EmailTestConfiguration;
import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import java.time.Duration;
import java.time.ZoneOffset;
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
import org.springframework.test.web.servlet.MockMvc;

@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = "revue.content.publish=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, EmailTestConfiguration.class})
class ExpiredCodeCleanupTests {
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private ExpiredCodeCleanup cleanup;
    @Autowired
    private AdjustableClock clock;

    @BeforeEach
    void startWithoutCodes() {
        jdbc.update("delete from auth_challenges");
        clock.startNextDayAtTenUtc();
    }

    @Test
    void codesStayForTwoDaysUsedOrNot(CapturedOutput output) throws Exception {
        String name = EmailLearner.signedUp(mvc).name;
        final UUID justKept = insertCode(name, Duration.ofDays(2), false);
        final UUID usedToday = insertCode(name, Duration.ofHours(1), true);
        insertCode(name, Duration.ofDays(2).plusMillis(1), true);
        insertCode(name, Duration.ofDays(3), true);

        cleanup.deleteDaily();

        assertThat(jdbc.queryForList("select id from auth_challenges", UUID.class))
            .containsExactlyInAnyOrder(justKept, usedToday);
        var event = StructuredEvents.named(output, "account.email_code_cleanup").getLast();
        assertThat(event.at("/email_code/deleted").asInt()).isEqualTo(2);
        assertThat(event.at("/job/trigger").asString()).isEqualTo("scheduled");
    }

    @Test
    void restartKeepsTheCodesThatTheDailyLimitsCount() throws Exception {
        var ana = EmailLearner.signedUp(mvc);
        for (int code = 1; code <= 5; code++) {
            assertThat(ana.propose(ana.address("code" + code)).getStatus()).isEqualTo(202);
        }
        ana.cancel();
        clock.advance(Duration.ofHours(13));

        cleanup.deleteAtStartup();

        assertThat(ana.propose(ana.address("sixth")).getStatus()).isEqualTo(429);
    }

    private UUID insertCode(String username, Duration age, boolean used) {
        var created = clock.instant().minus(age).atOffset(ZoneOffset.UTC);
        return jdbc.queryForObject("""
            insert into auth_challenges
                (id, user_id, purpose, email, token_hash, credential_version, created_at, expires_at, consumed_at)
            select gen_random_uuid(), id, 'VERIFY_EMAIL', 'ana@example.com',
                encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 0, ?, ?, ?
            from users where username = ?
            returning id
            """, UUID.class, created, created.plusDays(1), used ? created : null, username);
    }
}
