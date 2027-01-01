package com.revue.identity.application;

import java.util.Optional;

/** Recognizes the network of the current request again later, without keeping its address. */
@FunctionalInterface
public interface VisitorNetwork {
    /** Empty when the address can't be read or scrambled. The same network has another name in every scope. */
    Optional<String> nameIn(String scope);
}
