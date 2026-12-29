package com.revue.funnel.presentation;

import com.revue.funnel.application.FunnelCounter;
import com.revue.shared.presentation.PageReport;
import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Counts a step that a signed-out visitor's page reports. It needs no form token, because asking for one wakes the
 * database, and another site could only add to a total.
 */
@RestController
class StepCountController {
    private final FunnelCounter counter;

    StepCountController(FunnelCounter counter) {
        this.counter = counter;
    }

    @PostMapping(path = "/api/v1/step-counts", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void count(
        @RequestParam String step,
        @RequestParam(required = false) @Nullable String reviewer,
        @RequestParam(required = false) @Nullable String from,
        HttpServletRequest request) {
        if (!PageReport.comesFromSomeonesBrowser(request)) {
            return;
        }
        if (!counter.countReported(step, reviewer, from)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
    }
}
