package com.revue.reviews.application;

import com.revue.reviews.domain.CardText;
import com.revue.reviews.domain.DailyReviewScheduler;
import com.revue.reviews.domain.DeckTitle;
import com.revue.reviews.domain.MemoryModel;
import com.revue.reviews.domain.SharedDeckName;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.ToLongFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** A learner's private decks and cards. Each change runs under the learner's lock, like saving and reviewing. */
@Service
@Transactional
public class DeckService {
    public static final int MAX_DECKS_PER_LEARNER = 50;
    public static final int MAX_CARDS_PER_LEARNER = 5000;
    /** Room for 5,000 cards of 1,000 bytes. Without it, 15 accounts could fill the 1 GB free database. */
    public static final long MAX_TEXT_BYTES_PER_LEARNER = 5_000_000;
    /** Deleting and restoring rewrites every card, so repeating it could fill the database without adding a card. */
    public static final int MAX_DELETIONS_PER_DAY = 2 * MAX_CARDS_PER_LEARNER;
    private static final int RECOVERY_PAGE_SIZE = 20;
    public static final int MAX_CARDS_PER_IMPORT = 200;
    private static final Duration DELETION_WINDOW = Duration.ofDays(1);
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_SEARCH_LENGTH = 200;
    private final LearnerAccess learners;
    private final DeckStore store;
    private final Clock clock;
    private final MemoryModel memory;
    private final SharedDeckVisitors visitors;
    private final DeckLinkStore links;

    public DeckService(
        LearnerAccess learners,
        DeckStore store,
        Clock clock,
        MemoryModel memory,
        SharedDeckVisitors visitors,
        DeckLinkStore links) {
        this.learners = learners;
        this.store = store;
        this.clock = clock;
        this.memory = memory;
        this.visitors = visitors;
        this.links = links;
    }

    /** A deck title as the learner typed it, before it is checked. */
    public record DeckDraft(@Nullable String title) {
    }

    /** A rename confirmed against the exact title the learner saw. */
    public record RenameDraft(@Nullable String title, @Nullable String expectedTitle) {
    }

    /** Changes a deck's review status or moves it to Recently deleted. */
    public enum BulkAction {
        PAUSE,
        RESUME,
        DELETE
    }

    /** The identity and state of one selected deck before confirmation. */
    public record SelectedDeck(@Nullable String id, @Nullable String title, @Nullable Boolean archived) {
    }

    /** One action applied atomically to every confirmed target. */
    public record BulkDraft(@Nullable List<@Nullable SelectedDeck> decks, @Nullable BulkAction action) {
    }

    /** Card text as the learner typed it, before it is checked. */
    public record CardDraft(
        @Nullable String question,
        @Nullable String answer,
        @Nullable String explanation,
        @Nullable String memoryHook,
        @Nullable String source) {
    }

    /**
     * The cards a learner confirmed in a paste preview, in the order they appear there, and whether they took Revue's
     * prompt to an AI chat first. A page from before the prompt sends no such field.
     */
    public record ImportDraft(@Nullable List<CardDraft> cards, @Nullable Boolean fromAiChat) {
    }

    /** One deck with a bounded page of its cards and the cursor for the next page. */
    public record CardPage(
        DeckStore.Deck deck,
        DeckStore.Progress progress,
        List<DeckStore.Card> items,
        List<String> dueCardIds,
        @Nullable String nextCursor,
        DeckStore.@Nullable LinkSign linkSign) {
    }

    static final String DUE_CARD_CURSOR = "d";
    private static final Pattern CARD_PAGE_CURSOR = Pattern.compile("(" + DUE_CARD_CURSOR + ")?([1-9]\\d*)");

    public DeckStore.Deck createDeck(DeckDraft draft, @Nullable UUID requestId) {
        DeckTitle title = checkedTitle(draft.title());
        UUID learner = learners.lockCurrent();
        if (requestId != null) {
            var replay = store.replayDeck(learner, requestId, title);
            if (replay.isPresent()) {
                return replay.get();
            }
        }
        requireRoomFor(learner, "deck.create", new DeckStore.Storage(1, 0, 0));
        return store.createDeck(learner, title, requestId);
    }

    /** Saves a classmate's shared deck as the learner's own. Returns the deck they already have, theirs or a copy. */
    public DeckStore.Deck saveCopy(String code) {
        UUID learner = learners.lockCurrent();
        var visit = links.visit(learner, code);
        Long saved = visit.ownDeck() != null ? visit.ownDeck() : visit.copy();
        if (saved != null) {
            return store.deck(learner, saved).orElseThrow(DeckService::notFound);
        }
        var shared = links.sharedDeck(code).orElseThrow(DeckService::notFound);
        requireRoomFor(learner, "deck.copy", shared.storage());
        return links.saveCopy(learner, shared.id()).orElseThrow(DeckService::notFound);
    }

    @Transactional(propagation = Propagation.SUPPORTS)
    public DeckStore.DeckList decks() {
        return store.decks(learners.current(), clock.instant());
    }

    /** The learner's restorable deletions and the server clock used to select them. */
    public record RecentlyDeleted(
        List<DeckStore.RecentDeckDeletion> decks,
        List<DeckStore.RecentCardDeletion> cards,
        Instant serverTime) {
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public RecentlyDeleted recentlyDeleted() {
        var now = clock.instant();
        var learner = learners.current();
        return new RecentlyDeleted(
            store.recentlyDeletedDecks(learner, now),
            store.recentlyDeletedCards(learner, now),
            now);
    }

    public DeckStore.Deck renameDeck(long deckId, @Nullable String newTitle, @Nullable String expectedTitle) {
        DeckTitle title = checkedTitle(newTitle);
        String confirmation = expectedTitle == null ? null : checkedConfirmationTitle(expectedTitle);
        UUID learner = lockForSharedChange();
        SharedDeckName.blockedWord(title.value()).filter(_ -> links.isTurnedOn(learner, deckId)).ifPresent(word -> {
            throw DeckProblem.nameNotShareable(word);
        });
        return store.renameDeck(learner, deckId, title, confirmation).orElseThrow(DeckService::notFound);
    }

    public void setArchived(long deckId, boolean archived) {
        store.setArchived(learners.lockCurrent(), deckId, archived);
    }

    public DeckStore.Deletion deleteDeck(long deckId, UUID requestId) {
        return hideDecks(lockForSharedChange(), requestId, List.of(deckId), List.of());
    }

    public DeckStore.@Nullable Deletion applyBulkAction(BulkDraft draft, UUID requestId) {
        BulkAction action = draft.action();
        if (action == null) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        var targets = checkedDeckSelection(draft.decks());
        UUID learner = learners.lockCurrent();
        if (action == BulkAction.DELETE) {
            visitors.showChanges(learner);
            return hideDecks(learner, requestId, targets.stream().map(DeckStore.ActionTarget::id).toList(), targets);
        }
        store.setArchived(learner, targets, action == BulkAction.PAUSE);
        return null;
    }

    /** For changes that a classmate with a deck's link can see. */
    private UUID lockForSharedChange() {
        UUID learner = learners.lockCurrent();
        visitors.showChanges(learner);
        return learner;
    }

    private DeckStore.Deletion hideDecks(
        UUID learner,
        UUID requestId,
        List<Long> ids,
        List<DeckStore.ActionTarget> targets) {
        var now = clock.instant();
        return store.hideDecks(learner, requestId, ids, targets, now, now.plus(DELETION_WINDOW));
    }

    public DeckStore.Restoration undoDeletion(UUID requestId) {
        return store.undoDeletion(lockForSharedChange(), requestId, List.of(), clock.instant());
    }

    @Transactional(readOnly = true)
    public RecoveryPage deckDeletionItems(UUID requestId, int page) {
        int offset = recoveryOffset(page, MAX_DECKS_PER_LEARNER);
        return recoveryPage(
            store.deckDeletionItems(learners.current(), requestId, clock.instant(), offset, RECOVERY_PAGE_SIZE + 1));
    }

    public DeckStore.Restoration restoreSelectedDecks(UUID requestId, RecoverySelection selection) {
        var ids = checkedRecoveryIds(selection, MAX_DECKS_PER_LEARNER);
        return store.undoDeletion(lockForSharedChange(), requestId, ids, clock.instant());
    }

    /** The members of one deletion batch that the learner chose to restore. */
    public record RecoverySelection(@Nullable List<@Nullable String> ids) {
    }

    /** One page of the items that can still be restored. */
    public record RecoveryPage(List<DeckStore.RecoveryItem> items, boolean hasNext) {
    }

    private static int recoveryOffset(int page, int maxItems) {
        if (page < 0 || page > (maxItems - 1) / RECOVERY_PAGE_SIZE) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        return page * RECOVERY_PAGE_SIZE;
    }

    private static RecoveryPage recoveryPage(List<DeckStore.RecoveryItem> items) {
        boolean hasNext = items.size() > RECOVERY_PAGE_SIZE;
        return new RecoveryPage(hasNext ? items.subList(0, RECOVERY_PAGE_SIZE) : items, hasNext);
    }

    private static List<Long> checkedRecoveryIds(RecoverySelection selection, int limit) {
        if (selection.ids() == null || selection.ids().isEmpty() || selection.ids().size() > limit) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        var ids = new HashSet<Long>();
        for (var value : selection.ids()) {
            try {
                long id = Long.parseLong(value);
                if (id <= 0 || !ids.add(id)) {
                    throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
                }
            } catch (NumberFormatException error) {
                throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION, error);
            }
        }
        return List.copyOf(ids);
    }

    private static List<DeckStore.ActionTarget> checkedDeckSelection(@Nullable List<@Nullable SelectedDeck> decks) {
        if (decks == null || decks.isEmpty() || decks.size() > MAX_DECKS_PER_LEARNER) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        var ids = new HashSet<Long>();
        var targets = new ArrayList<DeckStore.ActionTarget>(decks.size());
        for (SelectedDeck deck : decks) {
            if (deck == null || deck.id() == null || deck.title() == null || deck.archived() == null) {
                throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
            }
            try {
                long id = Long.parseLong(deck.id());
                if (id <= 0 || !ids.add(id)) {
                    throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
                }
                targets.add(new DeckStore.ActionTarget(id, checkedConfirmationTitle(deck.title()), deck.archived()));
            } catch (NumberFormatException error) {
                throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION, error);
            }
        }
        return targets;
    }

    /** Reads the deck and the cards after the cursor: due cards first, then the rest, each in the order added. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public CardPage cards(long deckId, String after, int limit, String search) {
        var query = cardQuery(after, limit, search, clock.instant())
            .orElseThrow(() -> new DeckProblem(DeckProblem.Kind.INVALID_PAGE));
        UUID learner = learners.current();
        DeckStore.CardBatch batch = store.cardBatch(learner, deckId, query).orElseThrow(DeckService::notFound);
        return cardPage(batch, limit);
    }

    static Optional<DeckStore.CardQuery> cardQuery(String after, int limit, String search, Instant now) {
        String term = search.strip();
        boolean valid = limit >= 1
            && limit <= MAX_PAGE_SIZE
            && term.length() <= MAX_SEARCH_LENGTH
            && term.indexOf('\0') < 0;
        if (!valid) {
            return Optional.empty();
        }
        return pageStart(after).map(
            start -> new DeckStore.CardQuery(
                start.afterDueCard(),
                start.afterCardId(),
                limit + 1,
                term,
                DailyReviewScheduler.studyDate(now)));
    }

    private record PageStart(boolean afterDueCard, long afterCardId) {
    }

    private static Optional<PageStart> pageStart(String after) {
        if (after.isEmpty()) {
            return Optional.of(new PageStart(true, 0));
        }
        Matcher cursor = CARD_PAGE_CURSOR.matcher(after);
        if (!cursor.matches()) {
            return Optional.empty();
        }
        try {
            return Optional.of(new PageStart(cursor.group(1) != null, Long.parseLong(cursor.group(2))));
        } catch (NumberFormatException _) {
            return Optional.empty();
        }
    }

    static CardPage cardPage(DeckStore.CardBatch batch, int limit) {
        List<DeckStore.Card> found = batch.items();
        boolean hasNextPage = found.size() > limit;
        List<DeckStore.Card> items = List.copyOf(found.subList(0, Math.min(found.size(), limit)));
        List<String> due = items.stream().map(DeckStore.Card::id).filter(batch.dueCardIds()::contains).toList();
        return new CardPage(
            batch.deck(),
            batch.progress(),
            items,
            due,
            hasNextPage ? cursorAfter(items.getLast(), due) : null,
            batch.linkSign());
    }

    private static String cursorAfter(DeckStore.Card last, List<String> due) {
        return due.contains(last.id()) ? DUE_CARD_CURSOR + last.id() : last.id();
    }

    public DeckStore.Card addCard(long deckId, CardDraft draft, @Nullable UUID requestId) {
        CardText text = checkedText(draft);
        UUID learner = lockForSharedChange();
        if (!store.ownsDeck(learner, deckId)) {
            throw notFound();
        }
        if (requestId != null) {
            var replay = store.replayCard(learner, requestId, deckId, text);
            if (replay.isPresent()) {
                return replay.get();
            }
        }
        requireNewCardAnswer(text);
        requireRoomFor(learner, "card.add", new DeckStore.Storage(0, 1, text.textBytes()));
        return store.addCard(learner, deckId, text, requestId);
    }

    /**
     * Saves every confirmed card with its initial schedule, or none of them. An exact retry returns the first result,
     * even after that import filled the account.
     */
    public DeckStore.CardImport importCards(long deckId, ImportDraft draft, UUID requestId) {
        List<CardText> cards = checkedImport(draft);
        UUID learner = lockForSharedChange();
        if (!store.ownsDeck(learner, deckId)) {
            throw notFound();
        }
        var replay = store.replayImport(learner, requestId, deckId, cards);
        if (replay.isPresent()) {
            return replay.get();
        }
        cards.forEach(DeckService::requireNewCardAnswer);
        long textBytes = cards.stream().mapToLong(CardText::textBytes).sum();
        requireRoomFor(learner, "card.import", new DeckStore.Storage(0, cards.size(), textBytes));
        var schedule = new DeckStore.InitialSchedule(DailyReviewScheduler.PROFILE, memory.initialState());
        var origin = Boolean.TRUE.equals(draft.fromAiChat())
            ? DeckStore.ImportOrigin.HELPER
            : DeckStore.ImportOrigin.IMPORTED;
        return store.importCards(learner, deckId, new DeckStore.CardsToImport(cards, origin), requestId, schedule);
    }

    /** Replaces the card's text. The learner's schedule for the card is unchanged. */
    public DeckStore.Card editCard(long cardId, CardDraft draft, @Nullable Integer expectedVersion) {
        CardText text = checkedText(draft);
        UUID learner = lockForSharedChange();
        DeckStore.Card current = store.card(learner, cardId).orElseThrow(DeckService::notFound);
        if (hasText(current, text)) {
            return current;
        }
        if (!Objects.equals(expectedVersion, current.contentVersion())) {
            throw new DeckProblem(DeckProblem.Kind.STALE_CARD);
        }
        if (!text.answer().equals(current.answer())) {
            requireNewCardAnswer(text);
        }
        requireRoomFor(learner, "card.edit", new DeckStore.Storage(0, 0, text.textBytes() - textBytes(current)));
        return store.editCard(learner, current, text);
    }

    private static boolean hasText(DeckStore.Card card, CardText text) {
        return card.question().equals(text.question())
            && card.answer().equals(text.answer())
            && Objects.equals(card.explanation(), text.explanation())
            && Objects.equals(card.memoryHook(), text.memoryHook())
            && Objects.equals(card.source(), text.source());
    }

    private static long textBytes(DeckStore.Card card) {
        return CardText.textBytes(card.question(), card.answer(), card.explanation(), card.memoryHook(), card.source());
    }

    /** Moves the card and its study progress into the recovery window. */
    public void deleteCard(long cardId) {
        var learner = lockForSharedChange();
        var now = clock.instant();
        if (!store.hideCard(learner, cardId, now, now.plus(DELETION_WINDOW))) {
            throw notFound();
        }
    }

    /** All cards in this selection are deleted in one transaction. */
    public record CardDeletion(@Nullable List<@Nullable SelectedCard> cards) {
    }

    /** Card identity and the content version shown before confirmation. */
    public record SelectedCard(@Nullable String id, @Nullable Integer contentVersion) {
    }

    public void deleteCards(long deckId, CardDeletion draft) {
        deleteCardsRecoverably(deckId, UUID.randomUUID(), draft);
    }

    public DeckStore.CardDeletion deleteCardsRecoverably(long deckId, UUID requestId, CardDeletion draft) {
        var targets = checkedCardSelection(draft);
        var learner = lockForSharedChange();
        var now = clock.instant();
        return store.hideCards(learner, deckId, requestId, targets, now, now.plus(DELETION_WINDOW));
    }

    @Transactional(propagation = Propagation.SUPPORTS)
    public DeckStore.CardDeletionStatus cardDeletion(long deckId, UUID requestId) {
        return store.cardDeletion(learners.current(), deckId, requestId).orElseThrow(DeckService::notFound);
    }

    public DeckStore.CardRestoration undoCardDeletion(long deckId, UUID requestId) {
        return store.undoCardDeletion(lockForSharedChange(), deckId, requestId, List.of(), clock.instant());
    }

    @Transactional(readOnly = true)
    public RecoveryPage cardDeletionItems(long deckId, UUID requestId, int page) {
        int offset = recoveryOffset(page, MAX_CARDS_PER_LEARNER);
        return recoveryPage(
            store.cardDeletionItems(
                learners.current(),
                deckId,
                requestId,
                clock.instant(),
                offset,
                RECOVERY_PAGE_SIZE + 1));
    }

    public DeckStore.CardRestoration restoreSelectedCards(long deckId, UUID requestId, RecoverySelection selection) {
        var ids = checkedRecoveryIds(selection, MAX_CARDS_PER_LEARNER);
        return store.undoCardDeletion(lockForSharedChange(), deckId, requestId, ids, clock.instant());
    }

    public DeckStore.CardDeletionState cardDeletionState(long deckId, CardDeletion draft) {
        var targets = checkedCardSelection(draft);
        return store.cardDeletionState(learners.lockCurrent(), deckId, targets);
    }

    private static List<DeckStore.CardDeleteTarget> checkedCardSelection(CardDeletion draft) {
        var selection = draft.cards();
        if (selection == null || selection.isEmpty() || selection.size() > MAX_CARDS_PER_LEARNER) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        var ids = new HashSet<Long>();
        var targets = new ArrayList<DeckStore.CardDeleteTarget>(selection.size());
        for (SelectedCard card : selection) {
            var target = checkedCardDeletion(card);
            if (!ids.add(target.id())) {
                throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
            }
            targets.add(target);
        }
        return targets;
    }

    private static DeckStore.CardDeleteTarget checkedCardDeletion(@Nullable SelectedCard card) {
        if (card == null || card.id() == null || card.contentVersion() == null || card.contentVersion() < 1) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        try {
            long id = Long.parseLong(card.id());
            if (id <= 0) {
                throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
            }
            return new DeckStore.CardDeleteTarget(id, card.contentVersion());
        } catch (NumberFormatException error) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION, error);
        }
    }

    private enum StorageLimit {
        DECKS(DeckProblem.Kind.DECK_LIMIT, MAX_DECKS_PER_LEARNER, DeckStore.Storage::decks),
        CARDS(DeckProblem.Kind.CARD_LIMIT, MAX_CARDS_PER_LEARNER, DeckStore.Storage::cards),
        CARD_TEXT(DeckProblem.Kind.TEXT_LIMIT, MAX_TEXT_BYTES_PER_LEARNER, DeckStore.Storage::textBytes);

        private final DeckProblem.Kind refusal;
        private final long allowed;
        private final ToLongFunction<DeckStore.Storage> amount;

        StorageLimit(DeckProblem.Kind refusal, long allowed, ToLongFunction<DeckStore.Storage> amount) {
            this.refusal = refusal;
            this.allowed = allowed;
            this.amount = amount;
        }

        private long amountIn(DeckStore.Storage storage) {
            return amount.applyAsLong(storage);
        }

        /** Only an added amount can pass its limit, so an account already over one can still make other changes. */
        private boolean isPassed(DeckStore.Storage before, DeckStore.Storage added) {
            return amountIn(added) > 0 && amountIn(before) + amountIn(added) > allowed;
        }
    }

    /** The last check before a write, because it clears expired deletions when only they stand in the way. */
    private void requireRoomFor(UUID learner, String action, DeckStore.Storage added) {
        if (added.decks() <= 0 && added.cards() <= 0 && added.textBytes() <= 0) {
            return;
        }
        Instant now = clock.instant();
        DeckStore.StorageUse use = store.storageUse(learner, now);
        for (StorageLimit limit : StorageLimit.values()) {
            if (limit.isPassed(use.counted(), added)) {
                throw limitReached(learner, action, limit, use.counted(), added, now);
            }
        }
        if (Stream.of(StorageLimit.values()).anyMatch(limit -> limit.isPassed(use.stored(), added))) {
            store.clearExpiredDeletions(learner, now);
        }
    }

    private DeckProblem limitReached(
        UUID learner,
        String action,
        StorageLimit limit,
        DeckStore.Storage counted,
        DeckStore.Storage added,
        Instant now) {
        long used = limit.amountIn(counted);
        long requested = limit.amountIn(added);
        var refusal = new DeckProblem.LimitRefusal(
            limit.name().toLowerCase(Locale.ROOT),
            action,
            learner,
            used,
            requested,
            limit.allowed);
        return DeckProblem
            .limitReached(limit.refusal, refusal, capacityWait(learner, now, used + requested - limit.allowed, limit));
    }

    private long capacityWait(UUID learner, Instant now, long shortfall, StorageLimit limit) {
        long remaining = shortfall;
        for (var reservation : store.reservedCapacity(learner, now)) {
            remaining -= limit.amountIn(reservation.storage());
            if (remaining <= 0) {
                return Duration.between(now, reservation.undoUntil()).plusNanos(999_999_999).toSeconds();
            }
        }
        return 0;
    }

    private static List<CardText> checkedImport(ImportDraft draft) {
        List<CardDraft> drafts = draft.cards();
        if (drafts == null || drafts.isEmpty() || drafts.size() > MAX_CARDS_PER_IMPORT) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT);
        }
        List<CardText> cards = new ArrayList<>(drafts.size());
        for (CardDraft card : drafts) {
            if (card == null) {
                throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT);
            }
            cards.add(checkedText(card));
        }
        return cards;
    }

    private static void requireNewCardAnswer(CardText text) {
        if (text.answer().length() > CardText.MAX_ANSWER) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT);
        }
    }

    private static DeckTitle checkedTitle(@Nullable String title) {
        try {
            return new DeckTitle(title);
        } catch (IllegalArgumentException invalid) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT, invalid);
        }
    }

    private static String checkedConfirmationTitle(String title) {
        try {
            return DeckTitle.confirmationValue(title);
        } catch (IllegalArgumentException invalid) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT, invalid);
        }
    }

    private static CardText checkedText(CardDraft draft) {
        try {
            return new CardText(
                draft.question(),
                draft.answer(),
                draft.explanation(),
                draft.memoryHook(),
                draft.source());
        } catch (IllegalArgumentException invalid) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_TEXT, invalid);
        }
    }

    private static DeckProblem notFound() {
        return new DeckProblem(DeckProblem.Kind.NOT_FOUND);
    }
}
