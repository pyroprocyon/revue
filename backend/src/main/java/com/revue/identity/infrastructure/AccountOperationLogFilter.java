package com.revue.identity.infrastructure;

import com.revue.identity.application.AccountProblem;
import com.revue.shared.infrastructure.DatabaseAvailabilityFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.EnumSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.spi.LoggingEventBuilder;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Records auth command outcomes after Spring Session has finished saving or deleting the session. */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
class AccountOperationLogFilter extends OncePerRequestFilter {
    static final String AUTHENTICATED = "authenticated";
    static final String DELETION_RECOVERY = "deletion_recovery";
    static final String SIGNED_OUT_FROM = AccountOperationLogFilter.class.getName() + ".signedOutFrom";
    static final String DELETION_RECOVERY_ACCOUNT = AccountOperationLogFilter.class.getName() + ".deletionRecovery";
    static final String DENIAL_REASON = AccountOperationLogFilter.class.getName() + ".denialReason";
    static final String NETWORK_ID = AccountOperationLogFilter.class.getName() + ".networkId";
    static final String NETWORK_ID_FIELD = "network.id";
    static final String OPERATION_ID = "operation.id";

    private static final String LOGOUT_EVENT = "auth.logout";
    private static final String INVITE_EVENT = "auth.invite_verify";
    private static final String PASSWORD_CHANGE_EVENT = "account.password_change";
    private static final String PASSWORD_RESET_REQUEST_EVENT = "account.password_reset_request";
    private static final String PASSWORD_RESET_CONFIRM_EVENT = "account.password_reset_confirm";
    private static final String EMAIL_PROPOSAL_EVENT = "account.email_proposal";
    private static final String EMAIL_RESEND_EVENT = "account.email_resend";
    private static final String EMAIL_CONFIRM_EVENT = "account.email_confirm";
    private static final String EMAIL_CANCEL_EVENT = "account.email_cancel";
    private static final String EMAIL_REMOVAL_EVENT = "account.email_removal";
    private static final String DELETION_CANCEL_EVENT = "account.deletion_cancel";
    private static final String EVENT_NAME = "event.name";
    private static final String EVENT_OUTCOME = "event.outcome";
    private static final String EVENT_REASON = "event.reason";
    private static final String ENTITY_TYPE = "entity.type";
    private static final String STATE_FROM = "state.from";
    private static final String STATE_TO = "state.to";
    private static final String SESSION = "session";
    private static final String SUCCESS = "success";
    private static final String REJECTED = "rejected";
    private static final String FAILURE = "failure";

    private static final Map<String, String> NO_CONTENT_SUCCESSES = Map.ofEntries(
        Map.entry(INVITE_EVENT, "signup_granted"),
        Map.entry(PASSWORD_CHANGE_EVENT, "session_renewed"),
        Map.entry(PASSWORD_RESET_CONFIRM_EVENT, "password_replaced"),
        Map.entry(DELETION_CANCEL_EVENT, "account_not_eligible_for_sign_in"));

    /** Each reason says what is true after the request, because cancelling or removing nothing also succeeds. */
    private static final Map<String, String> EMAIL_SUCCESSES = Map.ofEntries(
        Map.entry(PASSWORD_RESET_REQUEST_EVENT, "code_sent_if_account_can_get_one"),
        Map.entry(EMAIL_PROPOSAL_EVENT, "code_made"),
        Map.entry(EMAIL_RESEND_EVENT, "code_made"),
        Map.entry(EMAIL_CONFIRM_EVENT, "address_verified"),
        Map.entry(EMAIL_CANCEL_EVENT, "no_address_waiting"),
        Map.entry(EMAIL_REMOVAL_EVENT, "no_verified_address"));

    private static final Set<AccountProblem.Kind> TURNED_OFF = EnumSet.of(
        AccountProblem.Kind.SIGNUP_CLOSED,
        AccountProblem.Kind.SIGNUP_PAUSED,
        AccountProblem.Kind.SIGNUP_FULL,
        AccountProblem.Kind.EMAIL_UNAVAILABLE);

    private static final Logger LOG = LoggerFactory.getLogger(AccountOperationLogFilter.class);

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !AccountRoutes.API.matches(request) && !AccountRoutes.OPERATIONS.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        String command = commandEvent(request);
        try (var _ = MDC.putCloseable(OPERATION_ID, UUID.randomUUID().toString())) {
            try {
                chain.doFilter(request, response);
            } catch (ServletException | IOException | RuntimeException ex) {
                if (command != null) {
                    LOG.atError()
                        .addKeyValue(EVENT_NAME, command)
                        .addKeyValue(EVENT_OUTCOME, FAILURE)
                        .addKeyValue(EVENT_REASON, "request_failed")
                        .log("Authentication request did not complete");
                }
                throw ex;
            }
            int status = response.getStatus();
            if (command != null) {
                logCommandResult(request, command, status);
            } else if (status == 401 || status == 403) {
                logAccessDenial(request, status);
            }
        }
    }

    private static void logCommandResult(HttpServletRequest request, String command, int status) {
        if (request.getAttribute(DELETION_RECOVERY_ACCOUNT) instanceof String accountId) {
            logDeletionRecoveryOpened(accountId);
        }
        if (status == 204 && NO_CONTENT_SUCCESSES.containsKey(command)) {
            logCommand(request, command, SUCCESS, NO_CONTENT_SUCCESSES.get(command), status);
        } else if (status < 300 && EMAIL_SUCCESSES.containsKey(command)) {
            logCommand(request, command, SUCCESS, EMAIL_SUCCESSES.get(command), status);
        } else if (status >= 400) {
            boolean refused = status < 500 || isTurnedOff(request) || DatabaseAvailabilityFilter.answered(request);
            logCommand(request, command, refused ? REJECTED : FAILURE, refusalReason(request, status), status);
        } else if (status == 200 && !LOGOUT_EVENT.equals(command)) {
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, command)
                .addKeyValue(EVENT_OUTCOME, SUCCESS)
                .addKeyValue(ENTITY_TYPE, SESSION)
                .addKeyValue(STATE_FROM, "unknown")
                .addKeyValue(STATE_TO, AUTHENTICATED)
                .log("Authentication session saved");
        } else if (status == 204 && request.getAttribute(SIGNED_OUT_FROM) instanceof String endedState) {
            LOG.atInfo()
                .addKeyValue(EVENT_NAME, LOGOUT_EVENT)
                .addKeyValue(EVENT_OUTCOME, SUCCESS)
                .addKeyValue(ENTITY_TYPE, SESSION)
                .addKeyValue(STATE_FROM, endedState)
                .addKeyValue(STATE_TO, "signed_out")
                .log("Session ended");
        } else if (status == 204) {
            logCommand(request, command, "no_change", "no_authenticated_session", status);
        }
    }

    private static boolean isTurnedOff(HttpServletRequest request) {
        return request.getAttribute(AccountProblem.class.getName()) instanceof AccountProblem.Kind kind
            && TURNED_OFF.contains(kind);
    }

    private static void logDeletionRecoveryOpened(String accountId) {
        LOG.atInfo()
            .addKeyValue(EVENT_NAME, "account.deletion_recovery_opened")
            .addKeyValue(EVENT_OUTCOME, SUCCESS)
            .addKeyValue(ENTITY_TYPE, SESSION)
            .addKeyValue("account.id", accountId)
            .addKeyValue(STATE_FROM, "unknown")
            .addKeyValue(STATE_TO, DELETION_RECOVERY)
            .log("Deletion recovery session saved");
    }

    private static void logAccessDenial(HttpServletRequest request, int status) {
        LOG.atInfo()
            .addKeyValue(EVENT_NAME, "auth.access_denied")
            .addKeyValue(EVENT_OUTCOME, REJECTED)
            .addKeyValue(EVENT_REASON, refusalReason(request, status))
            .addKeyValue("endpoint.group", AccountRoutes.OPERATIONS.matches(request) ? "operations" : "api")
            .addKeyValue("http.response.status_code", status)
            .log("Access denied");
    }

    private static void logCommand(
        HttpServletRequest request,
        String command,
        String outcome,
        String reason,
        int status) {
        var event = FAILURE.equals(outcome) ? LOG.atError() : LOG.atInfo();
        event.addKeyValue(EVENT_NAME, command)
            .addKeyValue(EVENT_OUTCOME, outcome)
            .addKeyValue(EVENT_REASON, reason)
            .addKeyValue(ENTITY_TYPE, entityType(command))
            .addKeyValue("http.response.status_code", status);
        addNetwork(event, request, status);
        event.log("Account command finished");
    }

    /**
     * Any other answer can share its operation ID with a line that holds the account's ID, such as a sent email, and
     * the two lines together would tie the account to a network.
     */
    private static void addNetwork(LoggingEventBuilder event, HttpServletRequest request, int status) {
        boolean namesNoAccount = status == 401 || status == 429;
        if (namesNoAccount && request.getAttribute(NETWORK_ID) instanceof String networkId) {
            event.addKeyValue(NETWORK_ID_FIELD, networkId);
        }
    }

    private static String entityType(String command) {
        return switch (command) {
            case PASSWORD_RESET_REQUEST_EVENT, PASSWORD_RESET_CONFIRM_EVENT -> "account_password";
            default -> EMAIL_SUCCESSES.containsKey(command) ? "account_email" : SESSION;
        };
    }

    private static String refusalReason(HttpServletRequest request, int status) {
        if (request.getAttribute(DENIAL_REASON) instanceof String known) {
            return known;
        }
        if (DatabaseAvailabilityFilter.answered(request)) {
            return "database_unavailable";
        }
        if (request.getAttribute(AccountProblem.class.getName()) instanceof AccountProblem.Kind kind) {
            return switch (kind) {
                case WRONG_PASSWORD, PASSWORD_REQUIRED, PASSWORD_NOT_ACCEPTED, SIGNUP_CLOSED, SIGNUP_PAUSED,
                    SIGNUP_FULL, SIGNUP_CHECK_REFUSED, SIGNUP_CHECK_EXPIRED, SIGNUP_CHECK_UNAVAILABLE, DELETION_PENDING,
                    DELETION_RECOVERY_REQUIRED, DELETION_DEADLINE_PASSED, EMAIL_UNAVAILABLE, EMAIL_IN_USE,
                    EMAIL_LIMIT_REACHED, TOO_MANY_CODES, CODE_NOT_ACCEPTED, CODE_ENDED ->
                    kind.name().toLowerCase(Locale.ROOT);
                default -> reason(status);
            };
        }
        return reason(status);
    }

    private static String reason(int status) {
        return switch (status) {
            case 400 -> "invalid_request";
            case 401 -> "authentication_required_or_rejected";
            case 403 -> "access_denied";
            case 409 -> "conflict";
            case 413 -> "request_too_large";
            case 429 -> "admission_limited";
            default -> "http_error";
        };
    }

    private static String commandEvent(HttpServletRequest request) {
        if (AccountRoutes.INVITE.matches(request)) {
            return INVITE_EVENT;
        }
        if (AccountRoutes.REGISTER.matches(request)) {
            return "auth.register";
        }
        if (AccountRoutes.LOGIN.matches(request)) {
            return "auth.login";
        }
        if (AccountRoutes.LOGOUT.matches(request)) {
            return LOGOUT_EVENT;
        }
        if (AccountRoutes.PASSWORD_CHANGE.matches(request)) {
            return PASSWORD_CHANGE_EVENT;
        }
        if (AccountRoutes.PASSWORD_RESET_REQUEST.matches(request)) {
            return PASSWORD_RESET_REQUEST_EVENT;
        }
        if (AccountRoutes.PASSWORD_RESET_CONFIRM.matches(request)) {
            return PASSWORD_RESET_CONFIRM_EVENT;
        }
        if (AccountRoutes.EMAIL_PROPOSAL.matches(request)) {
            return EMAIL_PROPOSAL_EVENT;
        }
        if (AccountRoutes.EMAIL_RESEND.matches(request)) {
            return EMAIL_RESEND_EVENT;
        }
        if (AccountRoutes.EMAIL_CONFIRM.matches(request)) {
            return EMAIL_CONFIRM_EVENT;
        }
        if (AccountRoutes.EMAIL_CANCEL.matches(request)) {
            return EMAIL_CANCEL_EVENT;
        }
        if (AccountRoutes.EMAIL_REMOVAL.matches(request)) {
            return EMAIL_REMOVAL_EVENT;
        }
        if (AccountRoutes.DELETION_REQUEST.matches(request)) {
            return "account.deletion_request";
        }
        if (AccountRoutes.DELETION_CANCEL.matches(request)) {
            return DELETION_CANCEL_EVENT;
        }
        return null;
    }
}
