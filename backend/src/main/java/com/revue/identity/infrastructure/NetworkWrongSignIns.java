package com.revue.identity.infrastructure;

import com.revue.identity.application.WrongSignIns;
import com.revue.identity.domain.AccountName;
import com.revue.identity.domain.EmailAddress;
import com.revue.identity.domain.Username;
import com.revue.identity.infrastructure.ClientNetwork.Network;
import com.revue.identity.infrastructure.NetworkAttempts.CountedTries;
import jakarta.servlet.http.HttpServletRequest;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

@Component
class NetworkWrongSignIns implements WrongSignIns {
    private final HttpServletRequest currentRequest;
    private final ClientNetwork networks;
    private final NetworkAttempts attempts;

    NetworkWrongSignIns(HttpServletRequest currentRequest, ClientNetwork networks, NetworkAttempts attempts) {
        this.currentRequest = currentRequest;
        this.networks = networks;
        this.attempts = attempts;
    }

    @Override
    public void forget(Username username, @Nullable EmailAddress email) {
        if (currentRequest.getAttribute(NetworkLimitFilter.NETWORK) instanceof Network network) {
            Stream.of(AccountName.of(username), new AccountName(null, email))
                .flatMap(name -> name.value().stream())
                .map(name -> new CountedTries(network, NetworkLimit.SIGN_IN_NAME, networks.nameHash(network, name)))
                .map(attempts::currentWindow)
                .forEach(attempts::forget);
        }
    }
}
