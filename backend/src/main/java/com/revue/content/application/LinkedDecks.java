package com.revue.content.application;

import java.util.Optional;
import java.util.UUID;

/** Finds decks by their link, and learns when one owner's decks, tests or account changed. */
public interface LinkedDecks {
    /** Empty for a code nobody has and for a link that is off. */
    Optional<LinkedDeck> deck(String code);

    /** Whether reports turned the link off until a check, so it can come back. */
    boolean isBeingChecked(String code);

    /** Call it inside the transaction that makes the change. Visitors see the result once it ends. */
    void ownerChanged(UUID owner);
}
