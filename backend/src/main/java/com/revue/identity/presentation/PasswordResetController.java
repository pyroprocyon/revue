package com.revue.identity.presentation;

import com.revue.identity.application.PasswordReset;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Exposes the password reset to a learner who can't sign in. The name is a username or a recovery email. */
@RestController
@RequestMapping("/api/v1/auth/password-reset")
public class PasswordResetController {
    private final PasswordReset passwordReset;

    public PasswordResetController(PasswordReset passwordReset) {
        this.passwordReset = passwordReset;
    }

    /** Accepts the request whether or not the account exists. Only an account with a verified email gets a code. */
    @PostMapping(consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void sendCode(@RequestParam String name) {
        passwordReset.sendCode(name);
    }

    /** Saves the new password and ends every session. It doesn't sign the learner in. */
    @PostMapping(path = "/confirm", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirm(@RequestParam String name, @RequestParam String code, @RequestParam String newPassword) {
        passwordReset.confirm(name, code, newPassword);
    }
}
