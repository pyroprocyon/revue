package com.revue.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.revue.identity.application.SignupInvites;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.UUID;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.context.support.WebApplicationContextUtils;

/** Authenticate through the actual pilot flow rather than bypassing account/version checks. */
public final class AccountFixtures {
    public static final String PILOT_INVITE_CODE = "synthetic-pilot-invite";
    public static final String PASSWORD = "kanji-ok";

    private AccountFixtures() {
    }

    /** Registers a disposable account through the real HTTP flow and returns its cookies. */
    public static Cookie[] signedIn(MockMvc mvc) throws Exception {
        Cookie csrf = mvc.perform(get("/api/v1/auth/csrf")).andReturn().getResponse().getCookie("XSRF-TOKEN");
        assertThat(csrf).isNotNull();
        var granted = mvc.perform(verifyInvite().cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue()))
            .andReturn()
            .getResponse();
        assertThat(granted.getStatus()).isEqualTo(204);
        Cookie grant = granted.getCookie("SESSION");
        assertThat(grant).isNotNull();
        var response = mvc
            .perform(
                post("/api/v1/auth/register").contentType("application/x-www-form-urlencoded")
                    .cookie(csrf, grant)
                    .header("X-XSRF-TOKEN", csrf.getValue())
                    .param("username", UUID.randomUUID().toString().replace("-", ""))
                    .param("password", PASSWORD))
            .andReturn()
            .getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getCookie("SESSION")).isNotNull();
        return new Cookie[] {response.getCookie("SESSION")};
    }

    /**
     * Starts a new guess window first. Test classes that freeze the clock share one server, so its one-minute window
     * may never end. Without this, their sign-ups can add up to the limit of 120 when the classes run in some orders.
     */
    public static MockHttpServletRequestBuilder verifyInvite() {
        return post("/api/v1/auth/invite").contentType("application/x-www-form-urlencoded")
            .param("code", PILOT_INVITE_CODE)
            .with(request -> {
                var app = WebApplicationContextUtils.getRequiredWebApplicationContext(request.getServletContext());
                ReflectionTestUtils.setField(app.getBean(SignupInvites.class), "windowEnds", Instant.MIN);
                return request;
            });
    }
}
