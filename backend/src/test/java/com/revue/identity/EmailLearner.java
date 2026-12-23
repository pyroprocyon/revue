package com.revue.identity;

import static com.revue.identity.AccountFixtures.PASSWORD;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.UUID;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** One signed-in learner's requests about their recovery email. */
public final class EmailLearner {
    public final String name;
    public final AccountBrowser browser;
    private final MockMvc mvc;

    private EmailLearner(MockMvc mvc, String name) {
        this.mvc = mvc;
        this.name = name;
        browser = new AccountBrowser(mvc);
    }

    public static EmailLearner signedUp(MockMvc mvc) throws Exception {
        var learner = new EmailLearner(mvc, UUID.randomUUID().toString().replace("-", ""));
        learner.browser.invite();
        assertThat(learner.send(AccountBrowser.signup(learner.name, PASSWORD)).getStatus()).isEqualTo(200);
        learner.browser.csrf();
        return learner;
    }

    /** The same learner on another device, for requests sent at the same time. */
    public EmailLearner onAnotherDevice() throws Exception {
        return signedIn(mvc, name);
    }

    public static EmailLearner signedIn(MockMvc mvc, String name) throws Exception {
        var learner = new EmailLearner(mvc, name);
        learner.browser.csrf();
        assertThat(learner.send(AccountBrowser.login(name, PASSWORD)).getStatus()).isEqualTo(200);
        learner.browser.csrf();
        return learner;
    }

    public String address(String label) {
        return label + "+" + name.substring(0, 12) + "@example.com";
    }

    public MockHttpServletResponse propose(String address) throws Exception {
        return propose(PASSWORD, address);
    }

    public MockHttpServletResponse propose(String password, String address) throws Exception {
        return send(form("/api/v1/me/email").param("password", password).param("email", address));
    }

    public MockHttpServletResponse proposeWithoutPassword(String address) throws Exception {
        return send(form("/api/v1/me/email").param("email", address));
    }

    public MockHttpServletResponse resend() throws Exception {
        return send(post("/api/v1/me/email/resend"));
    }

    public MockHttpServletResponse confirm(String code) throws Exception {
        return send(form("/api/v1/me/email/confirm").param("code", code));
    }

    public MockHttpServletResponse cancel() throws Exception {
        return send(post("/api/v1/me/email/cancel"));
    }

    public MockHttpServletResponse remove(String password) throws Exception {
        return send(form("/api/v1/me/email/removal").param("password", password));
    }

    public MockHttpServletResponse changePassword(String newPassword) throws Exception {
        return changePassword(PASSWORD, newPassword);
    }

    /** Asks for the form token that the change replaces, so the learner can go on. */
    public MockHttpServletResponse changePassword(String currentPassword, String newPassword) throws Exception {
        var answer = send(
            form("/api/v1/me/password").param("currentPassword", currentPassword).param("newPassword", newPassword));
        browser.csrf();
        return answer;
    }

    public MockHttpServletResponse requestDeletion() throws Exception {
        return send(form("/api/v1/me/deletion").param("password", PASSWORD));
    }

    /** What the page would show, as "verified/waiting". */
    public String state() throws Exception {
        var answer = send(get("/api/v1/me/email"));
        assertThat(answer.getStatus()).isEqualTo(200);
        JsonNode state = json(answer);
        return state.get("verified").asString("none") + "/" + state.get("waiting").asString("none");
    }

    public MockHttpServletResponse send(MockHttpServletRequestBuilder request) throws Exception {
        return browser.send(request).getResponse();
    }

    public static JsonNode json(MockHttpServletResponse response) {
        return JsonMapper.builder().build().readTree(response.getContentAsByteArray());
    }

    private static MockHttpServletRequestBuilder form(String path) {
        return post(path).contentType("application/x-www-form-urlencoded");
    }
}
