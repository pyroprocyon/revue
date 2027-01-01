package com.revue.reviews.application;

/** Tells the maintainer that a link waits for a check. */
@FunctionalInterface
public interface DeckCheckAlerts {
    /** Call it inside the transaction that turns the link off. Nothing is sent when that transaction rolls back. */
    void linkPaused();
}
