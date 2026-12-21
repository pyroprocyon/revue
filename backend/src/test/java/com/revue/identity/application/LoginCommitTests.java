package com.revue.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.revue.identity.domain.Account;
import com.revue.identity.domain.DeletionRequest;
import com.revue.identity.domain.PasswordHash;
import com.revue.identity.domain.Username;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class LoginCommitTests {
    private static final Instant NOW = Instant.parse("2026-11-09T00:00:00Z");
    private static final UUID ID = UUID.randomUUID();

    @Test
    void thePasswordProvedBeforeCredentialChangeCannotEstablishNewerSession() {
        var commit = commitFor(account(false, null));

        assertThatThrownBy(() -> commit.confirm(ID, 0)).isInstanceOf(AccountProblem.class);
        assertThatThrownBy(() -> commit.confirmSignIn(ID, 0)).isInstanceOf(AccountProblem.class);
    }

    @Test
    void anAccountWaitingForDeletionCanOnlyRecoverAndNeverPassesTheCheckBeforeStudyWrites() {
        var deletion = DeletionRequest.schedule(UUID.randomUUID(), NOW);
        var commit = commitFor(account(false, deletion));

        assertThat(commit.confirmSignIn(ID, 1)).isEqualTo(
            new LoginCommit.WaitingForDeletion(
                new DeletionRecovery(ID, deletion.id(), 1, NOW.plus(Duration.ofMinutes(10)))));
        assertThatThrownBy(() -> commit.confirm(ID, 1)).isInstanceOf(AccountProblem.class);
    }

    @Test
    void recoveryIsRefusedFromTheDeadlineAndUntilRestoredAccountsGetNewPassword() {
        var deletion = DeletionRequest.schedule(UUID.randomUUID(), NOW.minus(DeletionRequest.RECOVERY_WINDOW));
        var atDeadline = commitFor(account(false, deletion));
        var restored = commitFor(account(true, DeletionRequest.schedule(UUID.randomUUID(), NOW)));

        assertThatThrownBy(() -> atDeadline.confirmSignIn(ID, 1)).isInstanceOf(AccountProblem.class);
        assertThatThrownBy(() -> restored.confirmSignIn(ID, 1)).isInstanceOf(AccountProblem.class);
    }

    private static LoginCommit commitFor(Account account) {
        AccountQueries accounts = mock(AccountQueries.class);
        when(accounts.lock(ID))
            .thenReturn(Optional.of(new AccountQueries.Credentials(account, new PasswordHash("{test}encoded"))));
        return new LoginCommit(accounts, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static Account account(boolean resetRequired, DeletionRequest deletion) {
        return new Account(
            ID,
            null,
            NOW,
            null,
            null,
            1,
            resetRequired,
            NOW,
            "pilot-v1",
            NOW,
            deletion,
            new Username("student"));
    }
}
