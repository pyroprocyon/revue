package com.revue.identity.infrastructure;

import com.revue.identity.application.VisitorNetwork;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Unlike {@link ClientNetwork}, whose names end with each restart, this gives a network the same name for as long as
 * the email API key stays. Without that key the names could be turned back into addresses, so it gives none.
 */
@Component
class ScrambledVisitorNetwork implements VisitorNetwork {
    private final ClientNetwork networks;
    private final HttpServletRequest request;
    private final @Nullable SecretKey key;

    ScrambledVisitorNetwork(
        ClientNetwork networks,
        HttpServletRequest request,
        @Value("${revue.email.api-key}") String secret) {
        this.networks = networks;
        this.request = request;
        key = secret.isBlank() ? null : DerivedKey.of(secret.strip(), "revue visitor networks v1");
    }

    @Override
    public Optional<String> nameIn(String scope) {
        return key == null
            ? Optional.empty()
            : networks.address(request).map(address -> scrambled(key, scope, address));
    }

    private static String scrambled(SecretKey key, String scope, byte[] address) {
        try {
            Mac mac = Mac.getInstance(DerivedKey.ALGORITHM);
            mac.init(key);
            mac.update((scope + '\n').getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(mac.doFinal(address));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The network could not be scrambled", failure);
        }
    }
}
