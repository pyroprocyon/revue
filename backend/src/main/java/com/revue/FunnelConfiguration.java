package com.revue;

import com.revue.funnel.application.FunnelCounter;
import com.revue.identity.application.SignupCount;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Counts the accounts that identity creates as the funnel's last step. */
@Configuration(proxyBeanMethods = false)
class FunnelConfiguration {
    @Bean
    SignupCount signupCount(FunnelCounter counter) {
        return source -> counter.countSignup(source.reviewer(), source.linkTag());
    }
}
