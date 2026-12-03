package com.revue.shared.infrastructure;

import com.revue.identity.domain.ArchitectureDomainFixtures.Value;

/** Test-only shared-code examples. */
public final class ArchitectureSharedFixtures {

    private ArchitectureSharedFixtures() {
    }

    /** Shared-infrastructure fixture that adapters may use. */
    public record Helper(String name) {
    }

    /** Shared fixture with a forbidden module dependency. */
    public record ModuleLeak(Value value) {
    }
}
