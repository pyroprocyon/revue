package com.revue.identity.application;

import java.util.UUID;

/** Turns an account's deck links off while it waits for deletion, and on again when that is cancelled. */
@FunctionalInterface
public interface SharedDecks {
    /** Call it inside the transaction that changes the account. Visitors see the result once it ends. */
    void ownerChanged(UUID owner);
}
