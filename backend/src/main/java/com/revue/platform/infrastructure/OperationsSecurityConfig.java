package com.revue.platform.infrastructure;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.config.observation.SecurityObservationSettings;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;

/** Production database readiness and metrics share an operator credential independent of learner sessions. */
@Configuration(proxyBeanMethods = false)
public class OperationsSecurityConfig {
    @Bean
    @Order(1)
    SecurityFilterChain operationsSecurity(
        HttpSecurity http,
        @Value("${revue.operations.token:}") String token,
        @Value("${revue.operations.readiness.local:false}") boolean localReadiness) {
        if (!token.isEmpty() && token.length() < 32) {
            throw new IllegalArgumentException("Operations token must contain at least 32 characters");
        }
        http.securityMatcher("/actuator/metrics", "/actuator/metrics/**", "/actuator/health/readiness")
            .sessionManagement(sessions -> sessions.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .requestCache(cache -> cache.disable())
            .authorizeHttpRequests(requests -> {
                if (localReadiness) {
                    requests.requestMatchers(HttpMethod.GET, "/actuator/health/readiness").permitAll();
                }
                requests.anyRequest().access(operatorAccess(token));
            })
            .exceptionHandling(
                exceptions -> exceptions.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)));
        return http.build();
    }

    /**
     * Spring Security's request, authentication and authorization observations took 5–7% of request CPU in profiling,
     * and no alert reads them.
     */
    @Bean
    SecurityObservationSettings securityObservations() {
        return SecurityObservationSettings.noObservations();
    }

    private static AuthorizationManager<RequestAuthorizationContext> operatorAccess(String token) {
        byte[] expected = ("Bearer " + token).getBytes(StandardCharsets.UTF_8);
        return (authentication, context) -> {
            var request = context.getRequest();
            String supplied = request.getHeader("Authorization");
            boolean allowed = !token.isEmpty()
                && "GET".equals(request.getMethod())
                && supplied != null
                && MessageDigest.isEqual(expected, supplied.getBytes(StandardCharsets.UTF_8));
            return new AuthorizationDecision(allowed);
        };
    }
}
