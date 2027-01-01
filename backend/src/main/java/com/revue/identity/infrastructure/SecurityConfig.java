package com.revue.identity.infrastructure;

import com.revue.identity.application.AccountService;
import com.revue.identity.application.SignupInvites;
import com.revue.identity.application.SignupLimitStore;
import com.revue.identity.application.SignupStatus;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.CsrfConfigurer;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.session.ChangeSessionIdAuthenticationStrategy;
import org.springframework.security.web.authentication.session.CompositeSessionAuthenticationStrategy;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.context.DelegatingSecurityContextRepository;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfAuthenticationStrategy;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;

/**
 * Web security configuration.
 *
 * <p>The API and Actuator need a signed-in user, except the health check, which Docker Compose, the host and an uptime
 * monitor call without signing in, and the read-only endpoints behind the public sets and their trials. A signed-out
 * API request gets a plain 401 instead of a redirect to a login page, because the React app calls the API with fetch.
 *
 * <p>Everything outside {@code /api} and {@code /actuator} is the public React build: index.html for every browser
 * route, and the built assets. The React app then asks the API what the visitor may see. Keep every server route under
 * {@code /api}, because anything outside it is public.
 *
 * <p>Sign-in with a password uses JDBC sessions and CSRF protection.
 */
@Configuration(proxyBeanMethods = false)
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(
        HttpSecurity http,
        AccountService accounts,
        CookieCsrfTokenRepository csrf,
        SecurityContextRepository contexts) {
        var paths = PathPatternRequestMatcher.withDefaults();
        var pageReports = new OrRequestMatcher(
            paths.matcher(HttpMethod.POST, "/api/v1/step-counts"),
            paths.matcher(HttpMethod.POST, "/api/v1/page-crashes"));
        var publicRoutes = new OrRequestMatcher(
            pageReports,
            paths.matcher("/actuator/health"),
            paths.matcher("/actuator/health/liveness"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/catalog/subjects"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/catalog/groups"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/catalog/onboarding"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/*"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/*/demo-cards"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/*/link-image/*"),
            paths.matcher(HttpMethod.GET, "/api/v1/public-sets/share/*/summary"),
            paths.matcher(HttpMethod.GET, "/api/v1/shared-decks/*"),
            AccountRoutes.DECK_REPORT,
            paths.matcher(HttpMethod.POST, "/api/v1/deck-check"),
            paths.matcher(HttpMethod.POST, "/api/v1/deck-check/decision"),
            paths.matcher(HttpMethod.GET, "/api/v1/auth/csrf"),
            paths.matcher(HttpMethod.GET, "/api/v1/auth/session"),
            AccountRoutes.INVITE,
            AccountRoutes.SIGNUP_GRANT,
            AccountRoutes.SIGNUP_STATUS,
            AccountRoutes.REGISTER,
            AccountRoutes.LOGIN,
            AccountRoutes.LOGOUT,
            AccountRoutes.PASSWORD_RESET_REQUEST,
            AccountRoutes.PASSWORD_RESET_CONFIRM,
            AccountRoutes.DELETION_STATUS,
            AccountRoutes.DELETION_CANCEL);
        http.authorizeHttpRequests(
            requests -> requests.requestMatchers(publicRoutes)
                .permitAll()
                .requestMatchers(AccountRoutes.OPERATIONS)
                .denyAll()
                .requestMatchers(AccountRoutes.API)
                .hasAuthority("LEARNER")
                .anyRequest()
                .permitAll())
            .exceptionHandling(
                exceptions -> exceptions.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
            // By default Spring Security saves each rejected request in a new session, to redirect
            // back to it after sign-in. Revue never redirects to an address taken from the request,
            // and each saved request would write a session row to PostgreSQL. So turn it off.
            .requestCache(cache -> cache.disable())
            .csrf(config -> requireTokenExceptForPageReports(config, csrf, pageReports))
            .securityContext(config -> config.securityContextRepository(contexts))
            .logout(
                config -> config.logoutRequestMatcher(AccountRoutes.LOGOUT)
                    .invalidateHttpSession(true)
                    .clearAuthentication(true)
                    .deleteCookies("SESSION")
                    .addLogoutHandler((request, response, authentication) -> {
                        var session = request.getSession(false);
                        if (session != null && authentication != null) {
                            request.setAttribute(
                                AccountOperationLogFilter.SIGNED_OUT_FROM,
                                AccountOperationLogFilter.AUTHENTICATED);
                        } else if (session != null && HttpAccountSession.holdsDeletionRecovery(session)) {
                            request.setAttribute(
                                AccountOperationLogFilter.SIGNED_OUT_FROM,
                                AccountOperationLogFilter.DELETION_RECOVERY);
                        }
                    })
                    .logoutSuccessHandler((request, response, authentication) -> response.setStatus(204)))
            .addFilterBefore(new CurrentAccountFilter(accounts, publicRoutes), AuthorizationFilter.class);
        return http.build();
    }

    /**
     * Asking for a token opens a database connection, so a counted visit or crash could wake the paused hosted
     * database. These reports read no session, and another site could only add to a total.
     */
    @SuppressWarnings("java:S4502")
    private static void requireTokenExceptForPageReports(
        CsrfConfigurer<HttpSecurity> config,
        CookieCsrfTokenRepository csrf,
        RequestMatcher pageReports) {
        config.csrfTokenRepository(csrf)
            .csrfTokenRequestHandler(new LazySpaCsrfHandler())
            .ignoringRequestMatchers(pageReports);
    }

    @Bean
    SignupInvites signupInvites(Clock clock, @Value("${revue.signup.invite-code}") String code) {
        return new SignupInvites(clock, code);
    }

    @Bean
    SignupStatus signupStatus(
        SignupLimitStore limits,
        Clock clock,
        @Value("${revue.signup.answer-lifetime}") Duration lifetime) {
        return new SignupStatus(limits, clock, lifetime);
    }

    @Bean
    CookieCsrfTokenRepository csrfRepository() {
        // The SPA uses the bootstrap response token, so JavaScript need not read this cookie.
        return new CookieCsrfTokenRepository();
    }

    @Bean
    SecurityContextRepository securityContexts() {
        return new DelegatingSecurityContextRepository(
            new RequestAttributeSecurityContextRepository(),
            new HttpSessionSecurityContextRepository());
    }

    @Bean
    SessionAuthenticationStrategy accountSessions(CookieCsrfTokenRepository csrf) {
        // HttpAccountSession invokes this after proof. Registering it with the filter chain reads JDBC sessions
        // before the app can reject an incorrect invite.
        return new CompositeSessionAuthenticationStrategy(
            List.of(new ChangeSessionIdAuthenticationStrategy(), new CsrfAuthenticationStrategy(csrf)));
    }
}
