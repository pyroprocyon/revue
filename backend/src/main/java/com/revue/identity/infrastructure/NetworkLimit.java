package com.revue.identity.infrastructure;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.function.IntPredicate;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;

/**
 * Philippine mobile carriers and schools put many phones behind one address, so the numbers fit a class of 45. Only
 * {@code EMAIL_DAY} stops earlier, because all networks share 60 verification codes a day. {@code SIGN_IN} alone would
 * never stop someone who guesses at one name, because each name gets ten tries a minute from all networks together.
 */
enum NetworkLimit {
    SIGN_IN("network_sign_in", 120, Duration.ofMinutes(10), AccountRoutes.LOGIN, NetworkLimit::wasWrongSignIn),
    SIGN_IN_NAME("network_sign_in_name", 5, Duration.ofMinutes(10), AccountRoutes.LOGIN, NetworkLimit::wasWrongSignIn),
    SIGNUP("network_signup", 150, Duration.ofMinutes(10), AccountRoutes.REGISTER, NetworkLimit::wasNotTurnedAway),
    SIGNUP_DAY("network_signup_day", 60, Duration.ofDays(1), AccountRoutes.REGISTER, NetworkLimit::succeeded),
    RESET_DAY("network_reset_day", 30, Duration.ofDays(1), AccountRoutes.PASSWORD_RESET_REQUEST,
        NetworkLimit::succeeded),
    RESET_CONFIRM("network_reset_confirm", 60, Duration.ofMinutes(10), AccountRoutes.PASSWORD_RESET_CONFIRM,
        NetworkLimit::wasNotTurnedAway),
    EMAIL_DAY("network_email_day", 40, Duration.ofDays(1),
        new OrRequestMatcher(AccountRoutes.EMAIL_PROPOSAL, AccountRoutes.EMAIL_RESEND), NetworkLimit::succeeded),
    DECK_REPORT("network_deck_report", 60, Duration.ofMinutes(10), AccountRoutes.DECK_REPORT,
        NetworkLimit::wasNotTurnedAway);

    private final String logName;
    private final int most;
    private final Duration period;
    private final RequestMatcher requests;
    private final IntPredicate countedStatus;

    NetworkLimit(String logName, int most, Duration period, RequestMatcher requests, IntPredicate countedStatus) {
        this.logName = logName;
        this.most = most;
        this.period = period;
        this.requests = requests;
        this.countedStatus = countedStatus;
    }

    static List<NetworkLimit> on(HttpServletRequest request) {
        return Arrays.stream(values()).filter(limit -> limit.requests.matches(request)).toList();
    }

    String logName() {
        return logName;
    }

    int most() {
        return most;
    }

    boolean countsEachNameApart() {
        return this == SIGN_IN_NAME;
    }

    boolean lastsAday() {
        return period.equals(Duration.ofDays(1));
    }

    boolean counts(int status) {
        return countedStatus.test(status);
    }

    /** Windows follow the UTC clock, as the daily email code limits do. */
    Instant windowEnd(Instant now) {
        long seconds = period.toSeconds();
        return Instant.ofEpochSecond((now.getEpochSecond() / seconds + 1) * seconds);
    }

    private static boolean wasWrongSignIn(int status) {
        return status == 401;
    }

    private static boolean succeeded(int status) {
        return status >= 200 && status < 300;
    }

    /** The page repeats a 503 by itself while the database wakes, and a busy server answers a whole class with 429. */
    private static boolean wasNotTurnedAway(int status) {
        return status != 429 && status != 503;
    }
}
