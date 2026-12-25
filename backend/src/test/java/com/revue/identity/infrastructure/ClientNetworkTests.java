package com.revue.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import com.revue.identity.EmailTestConfiguration.AdjustableClock;
import com.revue.identity.infrastructure.NetworkLimitSettings.Mode;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;

@ExtendWith(OutputCaptureExtension.class)
class ClientNetworkTests {
    private static final String HEADER = "CF-Connecting-IP";
    private static final String WARNING = "No network limit applies";

    private final AdjustableClock clock = new AdjustableClock();
    private final ClientNetwork networks = started();

    @ParameterizedTest
    @CsvSource({"203.0.113.7, 203.0.113.7, true", "203.0.113.7, 203.0.113.8, false",
        "2001:db8:1:2::1, 2001:db8:1:2:ffff:ffff:ffff:ffff, true", "2001:db8:1:2::1, 2001:db8:1:3::1, false"})
    void ipv4AddressIsOneNetworkAndSoAreTheFirst64BitsOfIpv6(String one, String other, boolean sameNetwork) {
        boolean same = networks.of(from(one)).orElseThrow().equals(networks.of(from(other)).orElseThrow());

        assertThat(same).isEqualTo(sameNetwork);
    }

    @Test
    void everyStartUsesAnotherKeySoTheLoggedIdChanges() {
        var request = from("203.0.113.7");
        String id = networks.of(request).orElseThrow().id();

        assertThat(id).matches("[0-9a-f]{12}").isEqualTo(networks.of(request).orElseThrow().id());
        assertThat(started().of(request).orElseThrow().id()).isNotEqualTo(id);
    }

    @Test
    void hashOfNameHidesItAndDiffersOnEachNetwork() {
        var classroom = networks.of(from("203.0.113.7")).orElseThrow();
        var mobileData = networks.of(from("198.51.100.23")).orElseThrow();

        assertThat(networks.nameHash(classroom, "ana")).matches("[0-9a-f]{64}")
            .isEqualTo(networks.nameHash(classroom, "ana"))
            .isNotEqualTo(networks.nameHash(mobileData, "ana"))
            .isNotEqualTo(networks.nameHash(classroom, "ben"));
    }

    @Test
    void headersThatTheVisitorCanWriteAreNeverRead() {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("203.0.113.7");
        request.addHeader("X-Forwarded-For", "203.0.113.7");
        request.addHeader("Forwarded", "for=203.0.113.7");

        assertThat(networks.of(request)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "localhost", "203.0.113.7, 203.0.113.8", "203.0.113.777"})
    void brokenAddressNamesNoNetwork(String value, CapturedOutput output) {
        assertThat(networks.of(from(value))).isEmpty();

        assertThat(output.getAll()).contains(WARNING, "not_an_address");
        if (!value.isEmpty()) {
            assertThat(output.getAll()).doesNotContain(value);
        }
    }

    @Test
    void missingAndRepeatedHeadersNameNoNetworkAndWarnOnceAnHour(CapturedOutput output) {
        var repeated = from("203.0.113.7");
        repeated.addHeader(HEADER, "203.0.113.7");

        assertThat(networks.of(new MockHttpServletRequest())).isEmpty();
        assertThat(networks.of(repeated)).isEmpty();
        clock.advance(Duration.ofHours(1).minusSeconds(1));
        assertThat(networks.of(repeated)).isEmpty();
        assertThat(output.getAll()).containsOnlyOnce(WARNING)
            .contains("header_missing")
            .doesNotContain("header_repeated");

        clock.advance(Duration.ofSeconds(1));
        assertThat(networks.of(repeated)).isEmpty();
        assertThat(output.getAll()).containsOnlyOnce("header_repeated");
    }

    private ClientNetwork started() {
        return new ClientNetwork(new NetworkLimitSettings(Mode.OBSERVE, 1, HEADER), clock);
    }

    private static MockHttpServletRequest from(String address) {
        var request = new MockHttpServletRequest();
        request.addHeader(HEADER, address);
        return request;
    }
}
