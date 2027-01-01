package com.revue.identity.infrastructure.email;

import com.revue.identity.application.ResetCode;
import com.revue.identity.application.VerificationCode;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.infrastructure.persistence.JdbcEmailDeliveryStore;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.event.Level;
import org.slf4j.spi.LoggingEventBuilder;

/**
 * Sends emails one at a time on one background thread, so a slow email service never slows a request. Waiting emails
 * are kept in memory, so a restart can lose them. A learner can ask for another code.
 */
final class EmailQueue implements Emails, AutoCloseable {
    private static final int WAITING_PLACES = 20;
    private static final Duration CLOSING_LIMIT = Duration.ofSeconds(5);
    private static final String OPERATION_ID = "operation.id";
    private static final String REASON = "event.reason";
    private static final String FAILURE = "failure";
    private static final String FAILED = "email.failed";
    private static final String SKIPPED = "email.skipped";
    private static final String NOT_SENT = "skipped";
    private static final Logger LOG = LoggerFactory.getLogger(EmailQueue.class);

    private final ThreadPoolExecutor sender = new ThreadPoolExecutor(
        1,
        1,
        0,
        TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(WAITING_PLACES),
        Thread.ofPlatform().name("email-sender").daemon().factory());
    private final Set<UUID> accountsWaitingForResetCode = ConcurrentHashMap.newKeySet();
    private final ResendClient resend;
    private final JdbcEmailDeliveryStore deliveries;
    private final NoticeAllowance notices;
    private final EmailAddress maintainer;
    private final String siteUrl;
    private final Clock clock;

    EmailQueue(
        ResendClient resend,
        JdbcEmailDeliveryStore deliveries,
        NoticeAllowance notices,
        EmailAddress maintainer,
        String siteUrl,
        Clock clock) {
        this.resend = resend;
        this.deliveries = deliveries;
        this.notices = notices;
        this.maintainer = maintainer;
        this.siteUrl = siteUrl;
        this.clock = clock;
    }

    @Override
    public boolean available() {
        return true;
    }

    @Override
    public boolean hasRoom() {
        return sender.getQueue().remainingCapacity() > 0;
    }

    @Override
    public void sendVerificationCode(VerificationCode code) {
        enqueue(new Delivery(OutgoingEmail.of(code)));
    }

    @Override
    public void tell(UUID accountId, EmailAddress address, Notice notice) {
        var email = OutgoingEmail.of(accountId, address, notice);
        if (notices.take(accountId)) {
            enqueue(new Delivery(email));
        } else {
            event(Level.WARN, SKIPPED, NOT_SENT, email).addKeyValue(REASON, "notice_limit")
                .log("Notice not sent because the day's limit is reached");
        }
    }

    @Override
    public void sendResetCode(UUID accountId, Supplier<Optional<ResetCode>> makeCode) {
        if (accountsWaitingForResetCode.add(accountId)) {
            enqueue(new ResetCodeDelivery(accountId, makeCode));
        }
    }

    @Override
    public boolean canSend() {
        return true;
    }

    @Override
    public boolean sendToMaintainer(String subject, List<Part> parts, String closing) {
        var email = OutgoingEmail.toMaintainer(maintainer, EmailText.parts(subject, parts, closing, siteUrl));
        var answer = resend.send(email);
        logAnswer(email, answer);
        return !(answer instanceof ResendClient.Refused);
    }

    private void enqueue(Task task) {
        try {
            sender.execute(task);
        } catch (RejectedExecutionException _) {
            task.drop(sender.isShutdown() ? "shutting_down" : "queue_full");
        }
    }

    private static void logAnswer(OutgoingEmail email, ResendClient.Answer answer) {
        switch (answer) {
            case ResendClient.Accepted(String messageId) ->
                event(Level.INFO, "email.sent", "success", email).addKeyValue("provider.message_id", messageId)
                    .log("The email service accepted an email");
            case ResendClient.Refused(int status) ->
                event(Level.WARN, FAILED, FAILURE, email).addKeyValue(REASON, "refused")
                    .addKeyValue("http.response.status_code", status)
                    .log("The email service refused an email");
            case ResendClient.MaybeSent(String reason, int status) ->
                event(Level.WARN, FAILED, "unknown", email).addKeyValue(REASON, reason)
                    .addKeyValue("http.response.status_code", status)
                    .log("The email service refused a second try, but the first may have sent the email");
            case ResendClient.NoAnswer(String reason, _) ->
                event(Level.WARN, FAILED, "unknown", email).addKeyValue(REASON, reason)
                    .log("The email service did not answer, so the email may not have been sent");
        }
    }

    private static LoggingEventBuilder event(Level level, String name, String outcome, OutgoingEmail email) {
        var event = LOG.atLevel(level)
            .addKeyValue("event.name", name)
            .addKeyValue("event.outcome", outcome)
            .addKeyValue("email.kind", email.kind());
        if (email.accountId() != null) {
            event = event.addKeyValue("account.id", email.accountId().toString());
        }
        return email.holdsCode() ? event.addKeyValue("challenge.id", email.id().toString()) : event;
    }

    @Override
    public void close() {
        sender.shutdown();
        try {
            sender.awaitTermination(CLOSING_LIMIT.toSeconds(), TimeUnit.SECONDS);
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        }
        for (Runnable unsent : sender.shutdownNow()) {
            ((Task) unsent).drop("shutting_down");
        }
        resend.close();
    }

    private abstract static class Task implements Runnable {
        private final String operationId = MDC.get(OPERATION_ID);

        @Override
        public final void run() {
            try (var _ = MDC.putCloseable(OPERATION_ID, operationId)) {
                work();
            }
        }

        abstract void work();

        abstract void drop(String reason);
    }

    private final class ResetCodeDelivery extends Task {
        private final UUID accountId;
        private final Supplier<Optional<ResetCode>> makeCode;

        private ResetCodeDelivery(UUID accountId, Supplier<Optional<ResetCode>> makeCode) {
            this.accountId = accountId;
            this.makeCode = makeCode;
        }

        @Override
        void work() {
            try {
                makeCode.get()
                    .ifPresentOrElse(
                        code -> new Delivery(OutgoingEmail.of(code)).work(),
                        () -> logNoCode(Level.INFO, NOT_SENT, "account_or_limit_changed"));
            } catch (RuntimeException failure) {
                logNoCode(Level.ERROR, FAILURE, failure.getClass().getSimpleName());
            } finally {
                accountsWaitingForResetCode.remove(accountId);
            }
        }

        @Override
        void drop(String reason) {
            accountsWaitingForResetCode.remove(accountId);
            logNoCode(Level.WARN, FAILURE, reason);
        }

        private void logNoCode(Level level, String outcome, String reason) {
            LOG.atLevel(level)
                .addKeyValue("event.name", "email.reset_code_not_made")
                .addKeyValue("event.outcome", outcome)
                .addKeyValue(REASON, reason)
                .addKeyValue("account.id", accountId.toString())
                .log("No reset code was made for an accepted request");
        }
    }

    private final class Delivery extends Task {
        private final OutgoingEmail email;

        private Delivery(OutgoingEmail email) {
            this.email = email;
        }

        @Override
        void drop(String reason) {
            event(Level.WARN, FAILED, FAILURE, email).addKeyValue(REASON, reason)
                .log("Email dropped before it was sent");
        }

        @Override
        void work() {
            try {
                deliver();
            } catch (RuntimeException failure) {
                event(Level.ERROR, FAILED, FAILURE, email).addKeyValue(REASON, failure.getClass().getSimpleName())
                    .log("Email could not be sent");
            }
        }

        private void deliver() {
            boolean wanted = email.holdsCode()
                ? deliveries.codeIsCurrent(email.id())
                : deliveries.accountExists(email.accountId());
            if (!wanted) {
                event(Level.INFO, SKIPPED, NOT_SENT, email).addKeyValue(REASON, "no_longer_current")
                    .log("Email not sent because its code or account ended");
                return;
            }
            var answer = resend.send(email);
            logAnswer(email, answer);
            if (answer instanceof ResendClient.Accepted) {
                recordSent();
            }
        }

        private void recordSent() {
            if (!email.holdsCode()) {
                return;
            }
            try {
                deliveries.recordCodeSent(email.id(), clock.instant());
            } catch (RuntimeException failure) {
                event(Level.WARN, "email.sent_time_save", FAILURE, email)
                    .addKeyValue(REASON, failure.getClass().getSimpleName())
                    .log("An email was sent, but its time was not saved");
            }
        }
    }
}
