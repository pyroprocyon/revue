package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.AccountService;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.TransactionTimedOutException;

/** The server starts whether the warm-up sign-in is refused as planned or the database fails during it. */
class SignInWarmUpTests {
    private final Logger logger = (Logger) LoggerFactory.getLogger(SignInWarmUp.class);
    private final ListAppender<ILoggingEvent> events = new ListAppender<>();

    @BeforeEach
    void captureEvents() {
        events.start();
        logger.addAppender(events);
    }

    @AfterEach
    void stopCapturing() {
        logger.detachAppender(events);
    }

    static Stream<Arguments> refusals() {
        return Stream.of(
            Arguments.of(new AccountProblem(AccountProblem.Kind.INVALID_CREDENTIALS, "refused"), "success"),
            Arguments.of(new AccountProblem(AccountProblem.Kind.AUTHENTICATION_BUSY, "busy"), "failure"),
            Arguments.of(new TransactionTimedOutException("slow start"), "failure"));
    }

    @ParameterizedTest
    @MethodSource("refusals")
    void startupContinuesAndLogsWhetherTheWarmUpRan(RuntimeException refusal, String outcome) {
        var accounts = mock(AccountService.class);
        when(accounts.signIn(anyString(), anyString())).thenThrow(refusal);

        new SignInWarmUp(accounts).afterSingletonsInstantiated();

        assertThat(events.list).singleElement()
            .satisfies(
                event -> assertThat(event.getKeyValuePairs())
                    .anyMatch(pair -> "event.outcome".equals(pair.key) && outcome.equals(pair.value)));
    }
}
