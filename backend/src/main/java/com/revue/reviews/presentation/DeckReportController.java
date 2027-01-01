package com.revue.reviews.presentation;

import com.revue.reviews.application.DeckCheckService;
import com.revue.reviews.application.DeckCheckStore.CheckedDeck;
import com.revue.reviews.application.DeckProblem;
import com.revue.reviews.application.DeckReportService;
import org.jspecify.annotations.Nullable;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Takes reports of shared decks from anyone, and lets the maintainer check a reported deck from an email's link. */
@RestController
class DeckReportController {
    private final DeckReportService reports;
    private final DeckCheckService checks;

    DeckReportController(DeckReportService reports, DeckCheckService checks) {
        this.reports = reports;
        this.checks = checks;
    }

    record Report(@Nullable String reason) {
    }

    record CheckLink(@Nullable String secret) {
    }

    @PostMapping("/api/v1/deck-links/{code}/reports")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reportAsStudent(@PathVariable String code, @RequestBody Report report) {
        reports.reportAsStudent(code, report.reason());
    }

    @PostMapping("/api/v1/shared-decks/{code}/reports")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reportAsGuest(@PathVariable String code, @RequestBody Report report) {
        reports.reportAsGuest(code, report.reason());
    }

    @PostMapping("/api/v1/decks/{id}/link/reports/seen")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void markWrongAnswersSeen(@PathVariable long id) {
        reports.markWrongAnswersSeen(id);
    }

    /** Only reads, but by POST, because an address with the secret in it would reach server logs. */
    @PostMapping("/api/v1/deck-check")
    ResponseEntity<CheckedDeck> check(@RequestBody CheckLink link) {
        return privateAnswer(checks.deck(link.secret()));
    }

    @PostMapping("/api/v1/deck-check/decision")
    ResponseEntity<CheckedDeck> decide(@RequestBody DeckCheckService.Decision decision) {
        return privateAnswer(checks.decide(decision));
    }

    private static ResponseEntity<CheckedDeck> privateAnswer(CheckedDeck deck) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(deck);
    }

    @ExceptionHandler(DeckProblem.class)
    ResponseEntity<Void> problem(DeckProblem problem) {
        HttpStatus status = switch (problem.kind()) {
            case NOT_FOUND -> HttpStatus.NOT_FOUND;
            case STALE_DECK -> HttpStatus.CONFLICT;
            default -> HttpStatus.UNPROCESSABLE_CONTENT;
        };
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).build();
    }
}
