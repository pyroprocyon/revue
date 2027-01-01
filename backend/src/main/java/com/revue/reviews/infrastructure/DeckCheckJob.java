package com.revue.reviews.infrastructure;

import com.revue.reviews.application.DeckCheckAlerts;
import com.revue.reviews.application.DeckCheckEmail;
import com.revue.reviews.application.DeckReportStore;
import java.time.Clock;
import java.time.Duration;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Sends the day's email about shared decks: right after a link is turned off, or with the other daily jobs. */
@Component
class DeckCheckJob implements DeckCheckAlerts {
    private static final Duration REPORTS_KEPT_FOR = Duration.ofDays(90);
    private final DeckCheckEmail email;
    private final DeckReportStore reports;
    private final Clock clock;

    DeckCheckJob(DeckCheckEmail email, DeckReportStore reports, Clock clock) {
        this.email = email;
        this.reports = reports;
        this.clock = clock;
    }

    /** The reporter's answer doesn't wait for the email service. */
    @Override
    public void linkPaused() {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                Thread.ofVirtual().name("deck-check-email").start(DeckCheckJob.this::send);
            }
        });
    }

    // Neon pauses after five idle minutes, so this runs just after the other daily jobs and shares their wake-up.
    @Scheduled(cron = "0 4 12 * * *", zone = "Asia/Manila")
    void runDaily() {
        run("erase_old_reports", () -> reports.eraseBefore(clock.instant().minus(REPORTS_KEPT_FOR)));
        send();
    }

    private void send() {
        run("email", email::sendIfDue);
    }

    private static void run(String step, Runnable task) {
        try {
            task.run();
        } catch (RuntimeException failure) {
            LoggerFactory.getLogger(DeckCheckJob.class)
                .atWarn()
                .addKeyValue("event.name", "deck.check_job")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", failure.getClass().getSimpleName())
                .addKeyValue("job.step", step)
                .log("A step of the shared deck checks failed and will run again the next day");
        }
    }
}
