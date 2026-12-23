package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.AuthenticationAttemptStore;
import com.revue.identity.application.AuthenticationAttemptStore.Decision;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

class BoundedAuthenticationAdmissionTests {
    private final AuthenticationAttemptStore store = mock(AuthenticationAttemptStore.class);
    private final BoundedAuthenticationAdmission admission = new BoundedAuthenticationAdmission(
        store,
        new SimpleMeterRegistry());

    @Test
    void shortOverlapWaitsForThePermitBeforeSpendingAnAttempt() throws Exception {
        when(store.tryAcquire(anyString())).thenReturn(Decision.ADMITTED);
        var waiting = new FutureTask<>(() -> admission.enter("second"));
        Thread waiter;
        try (var _ = admission.enter("first")) {
            waiter = Thread.startVirtualThread(waiting);
            await().pollInterval(Duration.ofMillis(5))
                .atMost(Duration.ofMillis(500))
                .until(() -> waiter.getState() == Thread.State.TIMED_WAITING);
            verify(store, times(1)).tryAcquire(anyString());
        }
        waiting.get(1, TimeUnit.SECONDS).close();
        verify(store, times(2)).tryAcquire(anyString());
    }

    @Test
    void localCapacityRejectsWithoutSpendingSharedAttemptsAndDoubleCloseDoesNotIncreaseCapacity() {
        when(store.tryAcquire(anyString())).thenReturn(Decision.ADMITTED);
        var first = admission.enter("first");
        assertRejected("second", AccountProblem.Kind.AUTHENTICATION_BUSY);
        verify(store, times(1)).tryAcquire(anyString());
        first.close();
        first.close();
        try (var _ = admission.enter("second")) {
            assertRejected("third", AccountProblem.Kind.AUTHENTICATION_BUSY);
        }
        verify(store, never()).tryAcquire("first");
    }

    @Test
    void uncountedWorkSharesTheLocalPermitAndSpendsNoAttempt() {
        when(store.tryAcquire(anyString())).thenReturn(Decision.ADMITTED);
        try (var _ = admission.enterWithoutCounting()) {
            assertRejected("ana", AccountProblem.Kind.AUTHENTICATION_BUSY);
            assertThatThrownBy(admission::enterWithoutCounting).isInstanceOfSatisfying(
                AccountProblem.class,
                problem -> assertThat(problem.kind()).isEqualTo(AccountProblem.Kind.AUTHENTICATION_BUSY));
        }

        verify(store, never()).tryAcquire(anyString());
        admission.enter("ana").close();
    }

    @Test
    void sharedRejectionAndDatabaseFailureReleaseTheLocalPermit() {
        when(store.tryAcquire(anyString())).thenReturn(Decision.CONTENDED, Decision.EXHAUSTED)
            .thenThrow(new DataAccessResourceFailureException("offline"))
            .thenReturn(Decision.ADMITTED);
        assertRejected("first", AccountProblem.Kind.AUTHENTICATION_BUSY);
        assertRejected("first", AccountProblem.Kind.OVERLOADED);
        assertRejected("first", AccountProblem.Kind.OVERLOADED);
        try (var _ = admission.enter("first")) {
            assertRejected("second", AccountProblem.Kind.AUTHENTICATION_BUSY);
        }
    }

    @Test
    void unexpectedStoreErrorReleasesTheLocalPermit() {
        var failure = new LinkageError("Attempt store initialization failed");
        when(store.tryAcquire(anyString())).thenThrow(failure).thenReturn(Decision.ADMITTED);

        assertThatThrownBy(() -> admission.enter("first")).isSameAs(failure);
        admission.enter("second").close();
        verify(store, times(2)).tryAcquire(anyString());
    }

    private void assertRejected(String username, AccountProblem.Kind kind) {
        assertThatThrownBy(() -> admission.enter(username))
            .isInstanceOfSatisfying(AccountProblem.class, problem -> assertThat(problem.kind()).isEqualTo(kind));
    }
}
