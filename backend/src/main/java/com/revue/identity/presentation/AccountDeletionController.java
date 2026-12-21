package com.revue.identity.presentation;

import com.revue.identity.application.AccountDeletion;
import com.revue.identity.application.AccountService;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Exposes the deletion request to the signed-in learner, and its status and cancellation after a recovery sign-in. */
@RestController
public class AccountDeletionController {
    private final AccountDeletion deletion;

    public AccountDeletionController(AccountDeletion deletion) {
        this.deletion = deletion;
    }

    /** Schedules the deletion. It is a POST because HTTP gives the body of a DELETE no defined meaning. */
    @PostMapping(path = "/api/v1/me/deletion", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.ACCEPTED)
    public AccountDeletion.Scheduled request(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account,
        @RequestParam String password) {
        return deletion.request(account, password);
    }

    /** Returns the deadline to a browser that signed in to an account waiting for deletion. */
    @GetMapping("/api/v1/auth/deletion")
    public AccountDeletion.Pending pending() {
        return deletion.pending();
    }

    /** Cancels the deletion. A suspended account gets no profile, because it still can't sign in. */
    @PostMapping("/api/v1/auth/deletion/cancel")
    public ResponseEntity<AccountService.Profile> cancel() {
        return deletion.cancel().map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }
}
