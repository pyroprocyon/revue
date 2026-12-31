package com.revue.reviews.application;

import java.util.UUID;

/** Shows a learner's changes to the people who open their deck links. */
@FunctionalInterface
public interface SharedDeckVisitors {
    /** Call it inside the transaction that makes the change. Visitors see the result once it ends. */
    void showChanges(UUID learner);
}
