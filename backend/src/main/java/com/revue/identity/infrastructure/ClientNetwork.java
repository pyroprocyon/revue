package com.revue.identity.infrastructure;

import jakarta.servlet.http.HttpServletRequest;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Tells networks apart without keeping their addresses. Only the header that Cloudflare sets is read, because a
 * visitor can write {@code X-Forwarded-For} and {@code Forwarded}, and Spring takes the remote address from them. The
 * key changes at each start, so nobody can turn a hash back into an address or follow a network past a restart.
 */
@Component
class ClientNetwork {
    private static final Logger LOG = LoggerFactory.getLogger(ClientNetwork.class);
    private static final String ALGORITHM = "HmacSHA256";
    /** One home or phone can use every address that shares its first 64 bits. */
    private static final int IPV6_NETWORK_BYTES = 8;

    private final SecretKey key = newKey();
    private final LogPause missingAddressWarnings = new LogPause(Duration.ofHours(1));
    private final NetworkLimitSettings settings;
    private final Clock clock;

    ClientNetwork(NetworkLimitSettings settings, Clock clock) {
        this.settings = settings;
        this.clock = clock;
    }

    record Network(String hash) {
        private static final int ID_LENGTH = 12;

        String id() {
            return hash.substring(0, ID_LENGTH);
        }
    }

    /** Empty when the header doesn't hold exactly one address, so a change at the host can't lock everyone out. */
    Optional<Network> of(HttpServletRequest request) {
        return address(request).map(address -> new Network(hash(address)));
    }

    /** The part of the address that one home or phone shares. */
    Optional<byte[]> address(HttpServletRequest request) {
        if (settings.addressHeader() == null) {
            return Optional.empty();
        }
        List<String> values = Collections.list(request.getHeaders(settings.addressHeader()));
        if (values.size() != 1) {
            warn(values.isEmpty() ? "header_missing" : "header_repeated");
            return Optional.empty();
        }
        try {
            return Optional.of(networkPart(InetAddress.ofLiteral(values.getFirst())));
        } catch (IllegalArgumentException _) {
            warn("not_an_address");
            return Optional.empty();
        }
    }

    /** The same name has another hash on every network, so a hash can't show that two networks tried one name. */
    String nameHash(Network network, String name) {
        return hash((network.hash() + name).getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] networkPart(InetAddress address) {
        byte[] bytes = address.getAddress();
        return address instanceof Inet6Address ? Arrays.copyOf(bytes, IPV6_NETWORK_BYTES) : bytes;
    }

    private String hash(byte[] value) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal(value));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The value could not be hashed", failure);
        }
    }

    private static SecretKey newKey() {
        try {
            return KeyGenerator.getInstance(ALGORITHM).generateKey();
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("The key for networks could not be made", failure);
        }
    }

    private void warn(String reason) {
        if (missingAddressWarnings.allows(clock.instant())) {
            LOG.atWarn()
                .addKeyValue("event.name", "auth.client_address_missing")
                .addKeyValue("event.outcome", "failure")
                .addKeyValue("event.reason", reason)
                .log("No network limit applies while requests arrive without one client address");
        }
    }
}
