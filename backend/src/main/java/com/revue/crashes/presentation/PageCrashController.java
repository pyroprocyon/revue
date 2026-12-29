package com.revue.crashes.presentation;

import com.revue.crashes.application.CrashCounter;
import com.revue.shared.presentation.BrowserRoutes;
import com.revue.shared.presentation.PageReport;
import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Counts an error screen that a page reports, for learners and visitors alike. It needs no form token, because asking
 * for one wakes the database, and another site could only add to a total.
 */
@RestController
class PageCrashController {
    private static final String NOT_FOUND_PAGE = "notFound";
    private static final Pattern BUILD_ID = Pattern.compile("[0-9a-f]{16}");

    private final CrashCounter counter;
    private final BrowserRoutes routes;

    PageCrashController(CrashCounter counter, BrowserRoutes routes) {
        this.counter = counter;
        this.routes = routes;
    }

    @PostMapping(path = "/api/v1/page-crashes", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void count(@RequestParam String page, @RequestParam String build, HttpServletRequest request) {
        if (!isPageType(page) || !BUILD_ID.matcher(build).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (PageReport.comesFromSomeonesBrowser(request)) {
            counter.count(page, build);
        }
    }

    private boolean isPageType(String page) {
        return page.equals(NOT_FOUND_PAGE) || routes.hasPage(page);
    }
}
