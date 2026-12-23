package com.revue.identity.infrastructure;

import java.util.Objects;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("revue.network-limits")
record NetworkLimitSettings(Mode mode, int scale, @Nullable String addressHeader) {
    private static final int LARGEST_SCALE = 10;

    enum Mode {
        OFF,
        OBSERVE,
        ENFORCE
    }

    NetworkLimitSettings {
        Objects.requireNonNull(mode, "revue.network-limits.mode must be off, observe or enforce");
        if (scale < 1 || scale > LARGEST_SCALE) {
            throw new IllegalArgumentException("revue.network-limits.scale must be from 1 to " + LARGEST_SCALE);
        }
        if (mode != Mode.OFF && (addressHeader == null || addressHeader.isBlank())) {
            throw new IllegalArgumentException("revue.network-limits.address-header must name a header the host sets");
        }
    }
}
