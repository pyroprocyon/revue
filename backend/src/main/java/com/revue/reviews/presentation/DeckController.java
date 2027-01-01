package com.revue.reviews.presentation;

import com.revue.reviews.application.DeckLinkService;
import com.revue.reviews.application.DeckLinkStore;
import com.revue.reviews.application.DeckProblem;
import com.revue.reviews.application.DeckService;
import com.revue.reviews.application.DeckStore;
import com.revue.reviews.application.LibraryProblem;
import com.revue.reviews.application.PracticeService;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Private personal-deck endpoints; session eligibility and CSRF are enforced by security filters. */
@RestController
public class DeckController {
    private static final Logger LOG = LoggerFactory.getLogger(DeckController.class);
    private final DeckService decks;
    private final PracticeService practice;
    private final DeckLinkService links;
    private final Clock clock;

    private final boolean deckDeletionEnabled;

    public DeckController(
        DeckService decks,
        PracticeService practice,
        DeckLinkService links,
        Clock clock,
        @Value("${revue.deck-deletion.enabled:true}") boolean deckDeletionEnabled) {
        this.decks = decks;
        this.practice = practice;
        this.links = links;
        this.clock = clock;
        this.deckDeletionEnabled = deckDeletionEnabled;
    }

    @GetMapping("/api/v1/decks")
    DeckStore.DeckList list() {
        return decks.decks();
    }

    @PostMapping("/api/v1/decks")
    ResponseEntity<DeckStore.Deck> create(
        @RequestBody DeckService.DeckDraft draft,
        @RequestHeader(name = "Idempotency-Key", required = false) @Nullable UUID requestId) {
        return privateResponse(HttpStatus.CREATED, decks.createDeck(draft, requestId));
    }

    @PatchMapping("/api/v1/decks/{id}")
    ResponseEntity<DeckStore.Deck> rename(@PathVariable long id, @RequestBody DeckService.DeckDraft draft) {
        return privateResponse(HttpStatus.OK, decks.renameDeck(id, draft.title(), null));
    }

    @PatchMapping("/api/v1/decks/{id}/rename")
    ResponseEntity<DeckStore.Deck> renameConfirmed(@PathVariable long id, @RequestBody DeckService.RenameDraft draft) {
        if (draft.expectedTitle() == null) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        return privateResponse(HttpStatus.OK, decks.renameDeck(id, draft.title(), draft.expectedTitle()));
    }

    @PostMapping("/api/v1/decks/bulk")
    ResponseEntity<Void> bulk(@RequestBody DeckService.BulkDraft draft) {
        if (draft.action() == DeckService.BulkAction.DELETE) {
            requireDeletionEnabled();
        }
        decks.applyBulkAction(draft, UUID.randomUUID());
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    @PutMapping("/api/v1/decks/{id}/archive")
    ResponseEntity<Void> archive(@PathVariable long id) {
        decks.setArchived(id, true);
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    @DeleteMapping("/api/v1/decks/{id}/archive")
    ResponseEntity<Void> restore(@PathVariable long id) {
        decks.setArchived(id, false);
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    @DeleteMapping("/api/v1/decks/{id}")
    ResponseEntity<Void> delete(@PathVariable long id) {
        requireDeletionEnabled();
        decks.deleteDeck(id, UUID.randomUUID());
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    @PostMapping("/api/v1/decks/deletions")
    ResponseEntity<DeletionResult> deleteConfirmed(
        @RequestBody DeckService.BulkDraft draft,
        @RequestHeader(name = "Idempotency-Key") UUID requestId) {
        if (draft.action() != DeckService.BulkAction.DELETE) {
            throw new DeckProblem(DeckProblem.Kind.INVALID_SELECTION);
        }
        requireDeletionEnabled();
        return privateResponse(
            HttpStatus.OK,
            new DeletionResult(decks.applyBulkAction(draft, requestId), clock.instant()));
    }

    @GetMapping("/api/v1/decks/deletions")
    ResponseEntity<DeckService.RecentlyDeleted> recentlyDeleted() {
        return privateResponse(HttpStatus.OK, decks.recentlyDeleted());
    }

    private void requireDeletionEnabled() {
        if (!deckDeletionEnabled) {
            throw new DeckProblem(DeckProblem.Kind.DELETION_UNAVAILABLE);
        }
    }

    @PostMapping("/api/v1/decks/deletions/{requestId}/undo")
    ResponseEntity<DeckStore.Restoration> undoDeletion(@PathVariable UUID requestId) {
        return privateResponse(HttpStatus.OK, decks.undoDeletion(requestId));
    }

    @GetMapping("/api/v1/decks/deletions/{requestId}/items")
    ResponseEntity<DeckService.RecoveryPage> deckDeletionItems(
        @PathVariable UUID requestId,
        @RequestParam(defaultValue = "0") int page) {
        return privateResponse(HttpStatus.OK, decks.deckDeletionItems(requestId, page));
    }

    @PostMapping("/api/v1/decks/deletions/{requestId}/restore")
    ResponseEntity<DeckStore.Restoration> restoreSelectedDecks(
        @PathVariable UUID requestId,
        @RequestBody DeckService.RecoverySelection selection) {
        return privateResponse(HttpStatus.OK, decks.restoreSelectedDecks(requestId, selection));
    }

    @GetMapping("/api/v1/decks/{id}/link")
    ResponseEntity<DeckLinkStore.Link> link(@PathVariable long id) {
        return privateResponse(HttpStatus.OK, links.link(id));
    }

    @PutMapping("/api/v1/decks/{id}/link")
    ResponseEntity<DeckLinkStore.Link> saveLink(@PathVariable long id, @RequestBody DeckLinkService.LinkDraft draft) {
        return privateResponse(HttpStatus.OK, links.save(id, draft));
    }

    /** Tells a shared deck's page whether its visitor owns the deck or already saved a copy. */
    @GetMapping("/api/v1/deck-links/{code}")
    ResponseEntity<VisitedDeck> visit(@PathVariable String code) {
        var visit = links.visit(code);
        return privateResponse(HttpStatus.OK, new VisitedDeck(idText(visit.ownDeck()), idText(visit.copy())));
    }

    private static @Nullable String idText(@Nullable Long id) {
        return id == null ? null : id.toString();
    }

    @PostMapping("/api/v1/deck-links/{code}/copy")
    ResponseEntity<DeckStore.Deck> saveCopy(@PathVariable String code) {
        return privateResponse(HttpStatus.CREATED, decks.saveCopy(code));
    }

    @GetMapping("/api/v1/decks/{id}/cards")
    DeckService.CardPage cards(
        @PathVariable long id,
        @RequestParam(defaultValue = "") String after,
        @RequestParam(defaultValue = "20") int limit,
        @RequestParam(name = "q", defaultValue = "") String search) {
        return decks.cards(id, after, limit, search);
    }

    @GetMapping("/api/v1/decks/{id}/practice/suggestions")
    PracticeService.Suggestions practiceSuggestions(@PathVariable long id) {
        return practice.suggestions(id);
    }

    @GetMapping("/api/v1/decks/{deckId}/practice/cards/{cardId}")
    DeckStore.Card practiceCard(@PathVariable long deckId, @PathVariable long cardId) {
        return practice.card(deckId, cardId);
    }

    @PostMapping("/api/v1/decks/{deckId}/practice/cards/{cardId}/reveals")
    ResponseEntity<Void> logPractice(
        @PathVariable long deckId,
        @PathVariable long cardId,
        @RequestBody PracticeService.PracticeDraft draft) {
        practice.log(deckId, cardId, draft);
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    @PostMapping("/api/v1/decks/{id}/cards")
    ResponseEntity<DeckStore.Card> addCard(
        @PathVariable long id,
        @RequestBody DeckService.CardDraft draft,
        @RequestHeader(name = "Idempotency-Key", required = false) @Nullable UUID requestId) {
        return privateResponse(HttpStatus.CREATED, decks.addCard(id, draft, requestId));
    }

    @PostMapping("/api/v1/decks/{id}/import")
    ResponseEntity<DeckStore.CardImport> importCards(
        @PathVariable long id,
        @RequestBody DeckService.ImportDraft draft,
        @RequestHeader(name = "Idempotency-Key") UUID requestId) {
        return privateResponse(HttpStatus.CREATED, decks.importCards(id, draft, requestId));
    }

    @PatchMapping("/api/v1/cards/{id}")
    ResponseEntity<DeckStore.Card> editCard(
        @PathVariable long id,
        @RequestBody DeckService.CardDraft draft,
        @RequestHeader(name = "X-Content-Version", required = false) @Nullable Integer expectedVersion) {
        return privateResponse(HttpStatus.OK, decks.editCard(id, draft, expectedVersion));
    }

    @PostMapping("/api/v1/decks/{id}/cards/bulk-delete")
    ResponseEntity<Void> deleteCards(@PathVariable long id, @RequestBody DeckService.CardDeletion draft) {
        requireDeletionEnabled();
        decks.deleteCards(id, draft);
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    @PostMapping("/api/v1/decks/{id}/cards/bulk-delete/check")
    ResponseEntity<DeckStore.CardDeletionState> cardDeletionState(
        @PathVariable long id,
        @RequestBody DeckService.CardDeletion draft) {
        return privateResponse(HttpStatus.OK, decks.cardDeletionState(id, draft));
    }

    @PostMapping("/api/v1/decks/{id}/cards/deletions")
    ResponseEntity<CardDeletionResult> deleteRecoverableCards(
        @PathVariable long id,
        @RequestHeader("Idempotency-Key") UUID requestId,
        @RequestBody DeckService.CardDeletion draft) {
        requireDeletionEnabled();
        return privateResponse(
            HttpStatus.OK,
            new CardDeletionResult(decks.deleteCardsRecoverably(id, requestId, draft), clock.instant(), null));
    }

    @GetMapping("/api/v1/decks/{id}/cards/deletions/{requestId}")
    ResponseEntity<CardDeletionResult> cardDeletion(@PathVariable long id, @PathVariable UUID requestId) {
        var status = decks.cardDeletion(id, requestId);
        return privateResponse(
            HttpStatus.OK,
            new CardDeletionResult(status.deletion(), clock.instant(), status.restoration()));
    }

    @PostMapping("/api/v1/decks/{id}/cards/deletions/{requestId}/undo")
    ResponseEntity<DeckStore.CardRestoration> undoCardDeletion(@PathVariable long id, @PathVariable UUID requestId) {
        return privateResponse(HttpStatus.OK, decks.undoCardDeletion(id, requestId));
    }

    @GetMapping("/api/v1/decks/{id}/cards/deletions/{requestId}/items")
    ResponseEntity<DeckService.RecoveryPage> cardDeletionItems(
        @PathVariable long id,
        @PathVariable UUID requestId,
        @RequestParam(defaultValue = "0") int page) {
        return privateResponse(HttpStatus.OK, decks.cardDeletionItems(id, requestId, page));
    }

    @PostMapping("/api/v1/decks/{id}/cards/deletions/{requestId}/restore")
    ResponseEntity<DeckStore.CardRestoration> restoreSelectedCards(
        @PathVariable long id,
        @PathVariable UUID requestId,
        @RequestBody DeckService.RecoverySelection selection) {
        return privateResponse(HttpStatus.OK, decks.restoreSelectedCards(id, requestId, selection));
    }

    @DeleteMapping("/api/v1/cards/{id}")
    ResponseEntity<Void> deleteCard(@PathVariable long id) {
        requireDeletionEnabled();
        decks.deleteCard(id);
        return privateResponse(HttpStatus.NO_CONTENT, null);
    }

    record VisitedDeck(@Nullable String deckId, @Nullable String copyId) {
    }

    record DeletionResult(DeckStore.@Nullable Deletion deletion, Instant serverTime) {
    }

    record CardDeletionResult(
        DeckStore.CardDeletion deletion,
        Instant serverTime,
        DeckStore.@Nullable CardRestoration restoration) {
    }

    @ExceptionHandler(DeckProblem.class)
    ResponseEntity<ProblemDetail> problem(DeckProblem problem) {
        HttpStatus status = switch (problem.kind()) {
            case INVALID_TEXT, INVALID_SELECTION, INVALID_PRACTICE -> HttpStatus.UNPROCESSABLE_CONTENT;
            case INVALID_PAGE -> HttpStatus.BAD_REQUEST;
            case NOT_FOUND -> HttpStatus.NOT_FOUND;
            case DELETION_UNAVAILABLE -> HttpStatus.SERVICE_UNAVAILABLE;
            case UNDO_EXPIRED -> HttpStatus.GONE;
            case DECK_LIMIT, CARD_LIMIT, TEXT_LIMIT, STALE_DECK, STALE_CARD, CREATE_CONFLICT, LINK_TAKEN_DOWN,
                NAME_NOT_SHAREABLE -> HttpStatus.CONFLICT;
        };
        var body = ProblemDetail.forStatus(status);
        body.setProperty("reason", problem.kind().name());
        var refusal = problem.limitRefusal();
        if (refusal != null) {
            logLimitReached(refusal);
            if (problem.kind() == DeckProblem.Kind.CARD_LIMIT) {
                body.setProperty("availableCards", refusal.available());
            }
        }
        if (problem.blockedWord() != null) {
            body.setProperty("blockedWord", problem.blockedWord());
        }
        if (problem.retryAfterSeconds() > 0) {
            body.setProperty("retryAfterSeconds", problem.retryAfterSeconds());
        }
        return privateResponse(status, body);
    }

    private static void logLimitReached(DeckProblem.LimitRefusal refusal) {
        LOG.atInfo()
            .addKeyValue("event.name", "account.limit_reached")
            .addKeyValue("event.outcome", "rejected")
            .addKeyValue("event.action", refusal.action())
            .addKeyValue("actor.id", refusal.learner())
            .addKeyValue("limit.name", refusal.limit())
            .addKeyValue("limit.used", refusal.used())
            .addKeyValue("limit.requested", refusal.requested())
            .addKeyValue("limit.allowed", refusal.allowed())
            .log("Account limit refused a change");
    }

    @ExceptionHandler(LibraryProblem.class)
    ResponseEntity<Void> unauthenticated() {
        return privateResponse(HttpStatus.UNAUTHORIZED, null);
    }

    private static <T> ResponseEntity<T> privateResponse(HttpStatus status, T body) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore().cachePrivate()).body(body);
    }
}
