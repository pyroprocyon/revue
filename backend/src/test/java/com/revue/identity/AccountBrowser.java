package com.revue.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Keeps cookies and sends the form token between requests, as one browser does. */
public class AccountBrowser {
    public final Map<String, Cookie> cookies = new HashMap<>();
    private final MockMvc mvc;

    public AccountBrowser(MockMvc mvc) {
        this.mvc = mvc;
    }

    /** Verifies the pilot invite, which signup requires. */
    public void invite() throws Exception {
        csrf();
        assertThat(send(AccountFixtures.verifyInvite()).getResponse().getStatus()).isEqualTo(204);
    }

    public MvcResult csrf() throws Exception {
        return send(get("/api/v1/auth/csrf"));
    }

    /** Sends the request with this browser's cookies and keeps the ones that come back. */
    public MvcResult send(MockHttpServletRequestBuilder request) throws Exception {
        if (!cookies.isEmpty()) {
            request.cookie(cookies.values().toArray(Cookie[]::new));
        }
        Cookie csrf = cookies.get("XSRF-TOKEN");
        if (csrf != null) {
            request.header("X-XSRF-TOKEN", csrf.getValue());
        }
        MvcResult result = mvc.perform(request).andReturn();
        for (Cookie cookie : result.getResponse().getCookies()) {
            if (cookie.getMaxAge() == 0) {
                cookies.remove(cookie.getName());
            } else {
                cookies.put(cookie.getName(), cookie);
            }
        }
        return result;
    }

    /** The stored session ID, which the cookie holds in Base64. */
    public String sessionId() {
        return new String(Base64.getDecoder().decode(cookies.get("SESSION").getValue()), StandardCharsets.UTF_8);
    }

    public static MockHttpServletRequestBuilder signup(String username, String password) {
        return credentials("/api/v1/auth/register", username, password);
    }

    public static MockHttpServletRequestBuilder login(String username, String password) {
        return credentials("/api/v1/auth/login", username, password);
    }

    private static MockHttpServletRequestBuilder credentials(String path, String username, String password) {
        return post(path).contentType("application/x-www-form-urlencoded")
            .param("username", username)
            .param("password", password);
    }
}
