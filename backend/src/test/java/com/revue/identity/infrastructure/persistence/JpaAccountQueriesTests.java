package com.revue.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.TestcontainersConfiguration;
import com.revue.identity.application.AccountQueries;
import java.sql.SQLException;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class JpaAccountQueriesTests {
    private static final String LOCK_NOT_AVAILABLE = "55P03";

    @Autowired
    private AccountQueries accounts;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private DataSource dataSource;
    @Autowired
    private PlatformTransactionManager transactions;

    @Test
    void learnerLockBlocksOtherLearnerLocksButNotRowsThatReferenceTheAccount() {
        UUID id = UUID.randomUUID();
        jdbc.update("""
            insert into users (id, username, password_hash, created_at, credential_version, credential_reset_required)
            values (?, ?, '{test}encoded', now(), 0, false)
            """, id, "lock_" + id.toString().substring(0, 8));
        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            assertThat(accounts.lock(id)).isPresent();
            assertThat(lockedElsewhere(id, "for key share")).isFalse();
            assertThat(lockedElsewhere(id, "for share")).isTrue();
            assertThat(lockedElsewhere(id, "for no key update")).isTrue();
        });
    }

    private boolean lockedElsewhere(UUID id, String strength) {
        try (var other = dataSource.getConnection();
            var statement = other.prepareStatement("select 1 from users where id = ? " + strength + " nowait")) {
            statement.setObject(1, id);
            statement.executeQuery().close();
            return false;
        } catch (SQLException e) {
            if (LOCK_NOT_AVAILABLE.equals(e.getSQLState())) {
                return true;
            }
            throw new IllegalStateException(e);
        }
    }
}
