package com.revue.identity.presentation;

import com.revue.identity.application.AccountProblem;
import com.revue.identity.application.DeletionPending;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.util.Optional;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Translates account failures into safe HTTP problem responses. */
@RestControllerAdvice(assignableTypes = {AccountController.class, PasswordChangeController.class,
    PasswordResetController.class, RecoveryEmailController.class, AccountDeletionController.class})
public class AccountErrorHandler {
    @ExceptionHandler(AccountProblem.class)
    ResponseEntity<ProblemDetail> accountProblem(AccountProblem problem, HttpServletRequest request) {
        HttpStatus status = switch (problem.kind()) {
            case INVALID_CREDENTIALS -> HttpStatus.UNAUTHORIZED;
            case UNAVAILABLE_USERNAME, EMAIL_IN_USE, DELETION_PENDING, DELETION_DEADLINE_PASSED -> HttpStatus.CONFLICT;
            case INVITE_INVALID, WRONG_PASSWORD, PASSWORD_REQUIRED, PASSWORD_NOT_ACCEPTED, CODE_NOT_ACCEPTED,
                CODE_ENDED, SIGNUP_CHECK_REFUSED, SIGNUP_CHECK_EXPIRED -> HttpStatus.BAD_REQUEST;
            case INVITE_REQUIRED, DELETION_RECOVERY_REQUIRED -> HttpStatus.FORBIDDEN;
            case SIGNUP_CLOSED, SIGNUP_PAUSED, SIGNUP_FULL, SIGNUP_CHECK_UNAVAILABLE, EMAIL_UNAVAILABLE ->
                HttpStatus.SERVICE_UNAVAILABLE;
            case AUTHENTICATION_BUSY, OVERLOADED, TOO_MANY_CODES, EMAIL_LIMIT_REACHED -> HttpStatus.TOO_MANY_REQUESTS;
        };
        var builder = ResponseEntity.status(status);
        if (status == HttpStatus.TOO_MANY_REQUESTS) {
            builder.header(HttpHeaders.RETRY_AFTER, retryAfterSeconds(problem));
        }
        var detail = ProblemDetail.forStatusAndDetail(status, problem.getMessage());
        problemType(problem.kind()).map(URI::create).ifPresent(detail::setType);
        if (problem instanceof DeletionPending pending) {
            detail.setProperty("username", pending.username());
        }
        request.setAttribute(AccountProblem.class.getName(), problem.kind());
        return builder.body(detail);
    }

    private static String retryAfterSeconds(AccountProblem problem) {
        return problem.retryAfter()
            .map(wait -> Long.toString(wait.plusSeconds(1).minusNanos(1).toSeconds()))
            .orElse(problem.kind() == AccountProblem.Kind.AUTHENTICATION_BUSY ? "1" : "60");
    }

    private static Optional<String> problemType(AccountProblem.Kind kind) {
        return switch (kind) {
            case INVITE_REQUIRED -> Optional.of("/problems/signup-invite-required");
            case SIGNUP_CLOSED -> Optional.of("/problems/signup-closed");
            case SIGNUP_PAUSED, SIGNUP_FULL -> Optional.of("/problems/signup-paused");
            case SIGNUP_CHECK_REFUSED -> Optional.of("/problems/signup-check-refused");
            case SIGNUP_CHECK_EXPIRED -> Optional.of("/problems/signup-check-expired");
            case SIGNUP_CHECK_UNAVAILABLE -> Optional.of("/problems/signup-check-unavailable");
            case WRONG_PASSWORD -> Optional.of("/problems/wrong-password");
            case PASSWORD_REQUIRED -> Optional.of("/problems/password-required");
            case PASSWORD_NOT_ACCEPTED -> Optional.of("/problems/password-not-accepted");
            case DELETION_PENDING -> Optional.of("/problems/account-deletion-pending");
            case DELETION_RECOVERY_REQUIRED -> Optional.of("/problems/deletion-recovery-required");
            case DELETION_DEADLINE_PASSED -> Optional.of("/problems/deletion-deadline-passed");
            case EMAIL_UNAVAILABLE -> Optional.of("/problems/email-unavailable");
            case EMAIL_IN_USE -> Optional.of("/problems/email-in-use");
            case EMAIL_LIMIT_REACHED -> Optional.of("/problems/email-limit-reached");
            case TOO_MANY_CODES -> Optional.of("/problems/too-many-codes");
            case CODE_NOT_ACCEPTED -> Optional.of("/problems/code-not-accepted");
            case CODE_ENDED -> Optional.of("/problems/code-ended");
            case INVALID_CREDENTIALS, UNAVAILABLE_USERNAME, INVITE_INVALID, AUTHENTICATION_BUSY, OVERLOADED ->
                Optional.empty();
        };
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalidInput(IllegalArgumentException problem) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, problem.getMessage());
    }
}
