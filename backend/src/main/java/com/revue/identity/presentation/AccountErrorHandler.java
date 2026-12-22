package com.revue.identity.presentation;

import com.revue.identity.application.AccountProblem;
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
    AccountDeletionController.class})
public class AccountErrorHandler {
    @ExceptionHandler(AccountProblem.class)
    ResponseEntity<ProblemDetail> accountProblem(AccountProblem problem, HttpServletRequest request) {
        HttpStatus status = switch (problem.kind()) {
            case INVALID_CREDENTIALS -> HttpStatus.UNAUTHORIZED;
            case UNAVAILABLE_USERNAME, DELETION_PENDING, DELETION_DEADLINE_PASSED -> HttpStatus.CONFLICT;
            case INVITE_INVALID, WRONG_PASSWORD, PASSWORD_NOT_ACCEPTED -> HttpStatus.BAD_REQUEST;
            case INVITE_REQUIRED, DELETION_RECOVERY_REQUIRED -> HttpStatus.FORBIDDEN;
            case SIGNUP_CLOSED -> HttpStatus.SERVICE_UNAVAILABLE;
            case AUTHENTICATION_BUSY, OVERLOADED -> HttpStatus.TOO_MANY_REQUESTS;
        };
        var builder = ResponseEntity.status(status);
        if (status == HttpStatus.TOO_MANY_REQUESTS) {
            builder.header(
                HttpHeaders.RETRY_AFTER,
                problem.kind() == AccountProblem.Kind.AUTHENTICATION_BUSY ? "1" : "60");
        }
        var detail = ProblemDetail.forStatusAndDetail(status, problem.getMessage());
        problemType(problem.kind()).map(URI::create).ifPresent(detail::setType);
        request.setAttribute(AccountProblem.class.getName(), problem.kind());
        return builder.body(detail);
    }

    private static Optional<String> problemType(AccountProblem.Kind kind) {
        return switch (kind) {
            case INVITE_REQUIRED -> Optional.of("/problems/signup-invite-required");
            case SIGNUP_CLOSED -> Optional.of("/problems/signup-closed");
            case WRONG_PASSWORD -> Optional.of("/problems/wrong-password");
            case PASSWORD_NOT_ACCEPTED -> Optional.of("/problems/password-not-accepted");
            case DELETION_PENDING -> Optional.of("/problems/account-deletion-pending");
            case DELETION_RECOVERY_REQUIRED -> Optional.of("/problems/deletion-recovery-required");
            case DELETION_DEADLINE_PASSED -> Optional.of("/problems/deletion-deadline-passed");
            case INVALID_CREDENTIALS, UNAVAILABLE_USERNAME, INVITE_INVALID, AUTHENTICATION_BUSY, OVERLOADED ->
                Optional.empty();
        };
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalidInput(IllegalArgumentException problem) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, problem.getMessage());
    }
}
