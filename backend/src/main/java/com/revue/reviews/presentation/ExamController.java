package com.revue.reviews.presentation;

import com.revue.reviews.application.ExamAcesService;
import com.revue.reviews.application.ExamProblem;
import com.revue.reviews.application.ExamService;
import com.revue.reviews.application.LibraryProblem;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Private exam-date endpoints. Every answer to a change carries the learner's exams as they are after it. */
@RestController
public class ExamController {
    private final ExamService exams;
    private final ExamAcesService aces;

    public ExamController(ExamService exams, ExamAcesService aces) {
        this.exams = exams;
        this.aces = aces;
    }

    @GetMapping("/api/v1/me/exams")
    ExamService.Exams list() {
        return exams.exams();
    }

    @GetMapping("/api/v1/me/exams/{id}/aces")
    ExamAcesService.ExamAces aces(@PathVariable UUID id) {
        return aces.aces(id);
    }

    @PutMapping("/api/v1/me/exams/{id}")
    ExamService.Exams save(@PathVariable UUID id, @RequestBody ExamService.ExamDraft draft) {
        return exams.save(id, draft);
    }

    @DeleteMapping("/api/v1/me/exams/{id}")
    ExamService.Exams remove(@PathVariable UUID id) {
        return exams.remove(id);
    }

    @PutMapping("/api/v1/me/exams/{id}/result")
    ExamService.Exams saveResult(@PathVariable UUID id, @RequestBody ExamService.ResultDraft draft) {
        return exams.saveResult(id, draft);
    }

    @DeleteMapping("/api/v1/me/exams/{id}/result")
    ExamService.Exams removeResult(@PathVariable UUID id) {
        return exams.removeResult(id);
    }

    @PutMapping("/api/v1/me/exams/{id}/ask-later")
    ExamService.Exams askLater(@PathVariable UUID id) {
        return exams.askLater(id);
    }

    @PutMapping("/api/v1/me/exams/{id}/paused-decks")
    ExamService.Exams pauseDecks(@PathVariable UUID id, @RequestBody ExamService.PauseDraft draft) {
        return exams.pauseDecks(id, draft);
    }

    @ExceptionHandler(ExamProblem.class)
    ResponseEntity<ProblemDetail> problem(ExamProblem problem) {
        HttpStatus status = switch (problem.kind()) {
            case INVALID_EXAM, INVALID_DATE, INVALID_RESULT -> HttpStatus.UNPROCESSABLE_CONTENT;
            case DECK_UNAVAILABLE, EXAM_LIMIT, EXAM_CHANGED -> HttpStatus.CONFLICT;
        };
        var body = ProblemDetail.forStatus(status);
        body.setProperty("reason", problem.kind().name());
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore().cachePrivate()).body(body);
    }

    @ExceptionHandler(LibraryProblem.class)
    ResponseEntity<Void> unauthenticated() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
            .cacheControl(CacheControl.noStore().cachePrivate())
            .build();
    }
}
