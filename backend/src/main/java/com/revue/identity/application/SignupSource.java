package com.revue.identity.application;

import org.jspecify.annotations.Nullable;

/** The link tag and the reviewer that a signup page sent, unchecked. */
public record SignupSource(@Nullable String linkTag, @Nullable String reviewer) {
}
