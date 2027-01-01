package com.revue.reviews.application;

import com.revue.reviews.domain.CardText;
import com.revue.reviews.domain.DeckTitle;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Persistence port for personal decks. Every operation reaches only the given owner's rows. */
public interface DeckStore {
    /** A deck as its owner sees it in Library. */
    record Deck(String id, String title, long cardCount, boolean archived) {
    }

    /** Fields that must still match before a confirmed action writes any deck. */
    record ActionTarget(long id, String title, boolean archived) {
    }

    /** A personal card with the text version that reviews record. */
    record Card(
        String id,
        String question,
        String answer,
        @Nullable String explanation,
        @Nullable String memoryHook,
        @Nullable String source,
        int contentVersion) {
    }

    /**
     * Which cards a page reads: those that match the search and come after the given card, with due cards before the
     * others. The cursor names its group, because a card's due state can change between pages.
     */
    record CardQuery(boolean afterDueCard, long afterCardId, int limit, String search, LocalDate today) {
    }

    /**
     * The owner's review state for the deck. A paused deck has no due or new cards and no next date. New cards left
     * today is the owner's daily allowance, shared by all their decks and sets.
     */
    record Progress(long dueCards, long newCards, long newCardsLeftToday, @Nullable LocalDate nextReviewDate) {
    }

    /** What the Share button shows about the deck's link, without opening it. */
    enum LinkSign {
        ON,
        /** The link waits for a check, or people reported wrong answers that its owner hasn't read about. */
        NEWS
    }

    /** Deck metadata, review state and a bounded batch from the same read, with the batch's due cards. */
    record CardBatch(
        Deck deck,
        Progress progress,
        List<Card> items,
        Set<String> dueCardIds,
        @Nullable LinkSign linkSign) {
        public CardBatch {
            items = List.copyOf(items);
            dueCardIds = Set.copyOf(dueCardIds);
        }
    }

    /** The result of one confirmed import, as first saved. A retry returns the same count. */
    record CardImport(String deckId, int importedCards) {
    }

    /** The schedule every imported card starts with, before its first review. */
    record InitialSchedule(String schedulerId, String state) {
    }

    /** Receipt for one atomic deletion, including its server-owned deadline. */
    record Deletion(
        UUID requestId,
        List<String> deckIds,
        Instant deletedAt,
        Instant undoUntil,
        boolean restored,
        @Nullable String firstTitle) {
        public Deletion {
            deckIds = List.copyOf(deckIds);
        }
    }

    /** Visible decks and pending receipts from the same database snapshot. */
    record DeckList(List<Deck> items, List<Deletion> undoableDeletions, Instant serverTime) {
    }

    /** An account's personal decks and cards, and the UTF-8 bytes of the cards' text. */
    record Storage(long decks, long cards, long textBytes) {
    }

    /** What counts toward the account's limits, and all that is still stored, including expired deletions. */
    record StorageUse(Storage counted, Storage stored) {
    }

    StorageUse storageUse(UUID owner, Instant now);

    /** Erases the owner's deletions whose recovery window has ended. The caller holds the learner lock. */
    void clearExpiredDeletions(UUID owner, Instant now);

    /** Capacity reserved by one recoverable deletion. */
    record ReservedCapacity(Instant undoUntil, Storage storage) {
    }

    List<ReservedCapacity> reservedCapacity(UUID owner, Instant now);

    /** One restorable batch in Library. */
    record RecentDeckDeletion(
        UUID requestId,
        String firstId,
        @Nullable String firstTitle,
        int deckCount,
        long cardCount,
        Instant undoUntil) {
    }

    List<RecentDeckDeletion> recentlyDeletedDecks(UUID owner, Instant now);

    /** A pending member of a deletion batch. Cards have no nested count. */
    record RecoveryItem(String id, String name, @Nullable Long cardCount) {
    }

    List<RecoveryItem> deckDeletionItems(UUID owner, UUID requestId, Instant now, int offset, int limit);

    List<RecoveryItem> cardDeletionItems(UUID owner, long deckId, UUID requestId, Instant now, int offset, int limit);

    Optional<Deck> replayDeck(UUID owner, UUID requestId, DeckTitle title);

    Optional<Card> replayCard(UUID owner, UUID requestId, long deckId, CardText text);

    /**
     * Returns the saved result of an earlier import with this request ID. Throws a create conflict when that import
     * went to another deck or had other cards.
     */
    Optional<CardImport> replayImport(UUID owner, UUID requestId, long deckId, List<CardText> cards);

    void setArchived(UUID owner, long deckId, boolean archived);

    /** Changes review status only if the selected decks match the learner's confirmation. */
    void setArchived(UUID owner, List<ActionTarget> decks, boolean archived);

    Deck createDeck(UUID owner, DeckTitle title, @Nullable UUID requestId);

    /** Lists every deck the owner has, oldest first. */
    DeckList decks(UUID owner, Instant now);

    Optional<Deck> deck(UUID owner, long deckId);

    boolean ownsDeck(UUID owner, long deckId);

    /** Returns empty for a missing deck and rejects a supplied title that is no longer current. */
    Optional<Deck> renameDeck(UUID owner, long deckId, DeckTitle title, @Nullable String expectedTitle);

    Deletion hideDecks(
        UUID owner,
        UUID requestId,
        List<Long> ids,
        List<ActionTarget> targets,
        Instant now,
        Instant undoUntil);

    /** An acknowledged Undo and the affected decks that are currently visible. */
    record Restoration(List<Deck> items) {
    }

    Restoration undoDeletion(UUID owner, UUID requestId, List<Long> selection, Instant now);

    /** Adds the card after the deck's existing cards. The caller has confirmed that the owner has this deck. */
    Card addCard(UUID owner, long deckId, CardText text, @Nullable UUID requestId);

    /**
     * Adds the cards after the deck's existing cards, in the given order, each with its initial schedule. The caller
     * has confirmed that the owner has this deck and room for the cards.
     */
    CardImport importCards(UUID owner, long deckId, CardsToImport pasted, UUID requestId, InitialSchedule schedule);

    /** The confirmed cards of one paste, and how the learner made them. */
    record CardsToImport(List<CardText> cards, ImportOrigin origin) {
    }

    /** Saved with each card. HELPER cards came from an AI chat that the learner gave Revue's prompt. */
    enum ImportOrigin {
        IMPORTED,
        HELPER
    }

    /** Reads one page in the order the cards were added. Empty when the owner has no such deck. */
    Optional<CardBatch> cardBatch(UUID owner, long deckId, CardQuery query);

    Optional<Card> card(UUID owner, long cardId);

    /** Replaces the card's text and raises its content version. The caller has confirmed that the owner has it. */
    Card editCard(UUID owner, Card current, CardText text);

    /** Moves one card to Recently deleted. False when the owner has no such card. */
    boolean hideCard(UUID owner, long cardId, Instant now, Instant undoUntil);

    /** Confirms which version of a card the learner agreed to delete. */
    record CardDeleteTarget(long id, int contentVersion) {
    }

    /** Receipt for one card deletion batch. Card identity and scheduling stay intact until the deadline. */
    record CardDeletion(
        UUID requestId,
        String deckId,
        int cardCount,
        Instant deletedAt,
        Instant undoUntil,
        boolean restored,
        List<String> restoredCardIds) {
    }

    /** The batch label and destination shown in Recently deleted. */
    record RecentCardDeletion(
        UUID requestId,
        String deckId,
        String deckTitle,
        String firstId,
        @Nullable String firstQuestion,
        int cardCount,
        Instant undoUntil) {
    }

    List<RecentCardDeletion> recentlyDeletedCards(UUID owner, Instant now);

    CardDeletion hideCards(
        UUID owner,
        long deckId,
        UUID requestId,
        List<CardDeleteTarget> targets,
        Instant now,
        Instant undoUntil);

    /** The cards currently visible after Undo, including when the original request is replayed. */
    record CardRestoration(int cardCount, String deckTitle) {
    }

    /** The historical receipt and the current contents available to confirm a lost Undo reply. */
    record CardDeletionStatus(CardDeletion deletion, String deckTitle, boolean purged) {
        public @Nullable CardRestoration restoration() {
            return deletion.restored() ? new CardRestoration(deletion.restoredCardIds().size(), deckTitle) : null;
        }
    }

    Optional<CardDeletionStatus> cardDeletion(UUID owner, long deckId, UUID requestId);

    CardRestoration undoCardDeletion(UUID owner, long deckId, UUID requestId, List<Long> selection, Instant now);

    /** What the learner owns now after an unconfirmed deletion. */
    enum CardDeletionState {
        DELETED,
        UNCHANGED,
        CHANGED
    }

    CardDeletionState cardDeletionState(UUID owner, long deckId, List<CardDeleteTarget> targets);
}
