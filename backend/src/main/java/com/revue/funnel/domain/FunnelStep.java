package com.revue.funnel.domain;

import java.util.Arrays;
import java.util.Optional;

/** One step between opening a Revue link and having an account. */
public enum FunnelStep {
    OPEN("open"),
    TRIAL_START("trial_start"),
    TRIAL_FINISH("trial_finish"),
    SIGNUP("signup");

    private final String storedName;

    FunnelStep(String storedName) {
        this.storedName = storedName;
    }

    public String storedName() {
        return storedName;
    }

    /** Finds a step that a page may report. Only the server knows that an account was created. */
    public static Optional<FunnelStep> reportedByPage(String name) {
        return Arrays.stream(values()).filter(step -> step != SIGNUP && step.storedName.equals(name)).findFirst();
    }
}
