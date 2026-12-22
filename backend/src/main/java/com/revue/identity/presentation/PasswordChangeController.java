package com.revue.identity.presentation;

import com.revue.identity.application.AccountService;
import com.revue.identity.application.PasswordChange;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Exposes the password change to the signed-in learner. */
@RestController
public class PasswordChangeController {
    private final PasswordChange passwordChange;

    public PasswordChangeController(PasswordChange passwordChange) {
        this.passwordChange = passwordChange;
    }

    /** Replaces the password and the form token, so the browser needs a new token for its next write. */
    @PostMapping(path = "/api/v1/me/password", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void change(
        @RequestAttribute(AccountService.EligibleAccount.REQUEST_ATTRIBUTE) AccountService.EligibleAccount account,
        @RequestParam String currentPassword,
        @RequestParam String newPassword) {
        passwordChange.change(account, currentPassword, newPassword);
    }
}
