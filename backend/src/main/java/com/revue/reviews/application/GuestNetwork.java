package com.revue.reviews.application;

/** Tells guests apart by network, without showing the address. */
@FunctionalInterface
public interface GuestNetwork {
    /** The same network has another name for each deck. Guests whose address can't be read share one name. */
    String nameFor(long deckId);
}
