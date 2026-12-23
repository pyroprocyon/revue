package com.revue.identity;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** A browser without a session, which can only ask for a reset code, use it and sign in. */
public final class LockedOutBrowser {
    private final AccountBrowser browser;

    public LockedOutBrowser(MockMvc mvc) throws Exception {
        browser = new AccountBrowser(mvc);
        browser.csrf();
    }

    /** The name is a username or an email address. */
    public MockHttpServletResponse askForCode(String name) throws Exception {
        return send(form("/api/v1/auth/password-reset").param("name", name));
    }

    public MockHttpServletResponse confirm(String name, String code, String newPassword) throws Exception {
        return send(
            form("/api/v1/auth/password-reset/confirm").param("name", name)
                .param("code", code)
                .param("newPassword", newPassword));
    }

    /** Asks for the form token that a new session replaces, so the learner can go on. */
    public MockHttpServletResponse signIn(String username, String password) throws Exception {
        var answer = send(AccountBrowser.login(username, password));
        browser.csrf();
        return answer;
    }

    public MockHttpServletResponse send(MockHttpServletRequestBuilder request) throws Exception {
        return browser.send(request).getResponse();
    }

    private static MockHttpServletRequestBuilder form(String path) {
        return post(path).contentType("application/x-www-form-urlencoded");
    }
}
