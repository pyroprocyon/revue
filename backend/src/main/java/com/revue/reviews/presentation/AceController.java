package com.revue.reviews.presentation;

import com.revue.reviews.application.AceService;
import com.revue.reviews.application.LibraryProblem;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** The learner's own Aces. Nobody else can read them, and nothing compares learners. */
@RestController
public class AceController {
    private final AceService aces;

    public AceController(AceService aces) {
        this.aces = aces;
    }

    @GetMapping("/api/v1/me/aces")
    AceService.Aces aces() {
        return aces.aces();
    }

    @ExceptionHandler(LibraryProblem.class)
    ResponseEntity<Void> unauthenticated() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
            .cacheControl(CacheControl.noStore().cachePrivate())
            .build();
    }
}
