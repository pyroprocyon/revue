package com.revue.identity.presentation;

import com.revue.identity.application.AccountService;
import com.revue.identity.application.RecoveryEmail;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Exposes the recovery email to the signed-in learner. */
@RestController
@RequestMapping("/api/v1/me/email")
public class RecoveryEmailController {
    private final RecoveryEmail recoveryEmail;

    public RecoveryEmailController(RecoveryEmail recoveryEmail) {
        this.recoveryEmail = recoveryEmail;
    }

    @GetMapping
    public RecoveryEmail.State state(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account) {
        return recoveryEmail.state(account);
    }

    /**
     * Sends a code to a new address. The verified address stays until the new one is confirmed. Only the browser that
     * just created the account may leave out the password.
     */
    @PostMapping(consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void propose(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account,
        @RequestParam(required = false) @Nullable String password,
        @RequestParam String email) {
        if (password == null) {
            recoveryEmail.proposeAfterSignup(account, email);
        } else {
            recoveryEmail.propose(account, password, email);
        }
    }

    /** Sends a new code to the waiting address. The older code stops working. */
    @PostMapping("/resend")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void resend(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account) {
        recoveryEmail.resend(account);
    }

    /** Confirms the waiting address with the code sent to it. */
    @PostMapping(path = "/confirm", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public RecoveryEmail.State confirm(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account,
        @RequestParam String code) {
        return recoveryEmail.confirm(account, code);
    }

    /** Drops the waiting address and keeps the verified one. */
    @PostMapping("/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account) {
        recoveryEmail.cancel(account);
    }

    /** Removes the verified address. It is a POST because HTTP gives the body of a DELETE no defined meaning. */
    @PostMapping(path = "/removal", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account,
        @RequestParam String password) {
        recoveryEmail.remove(account, password);
    }
}
