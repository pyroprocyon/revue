package com.revue.content.application;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Read port for decks whose link is on. A link counts as off while its deck is in Recently deleted, and while its
 * owner's account waits for deletion or is suspended.
 */
public interface LinkedDeckQueries {
    Map<String, UUID> ownersByCode();

    /** The decks whose links changed last, at most {@code limit} of them. */
    List<LinkedDeck> latest(int limit);

    List<LinkedDeck> ofOwner(UUID owner);

    Optional<LinkedDeck> byCode(String code);

    /** Codes whose link reports turned off until a check, with their owners. */
    Map<String, UUID> codesBeingChecked();

    Set<String> codesBeingChecked(UUID owner);
}
