package com.revue.shared.presentation;

import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;
import org.springframework.http.HttpHeaders;

/** Tells which reports from Revue's own pages count. Those requests carry no form token, so any site can send one. */
public final class PageReport {
    /** Crawlers and scanners that run the app's code. "Cubot" is a phone brand. */
    private static final Pattern AUTOMATED_BROWSER = Pattern.compile(
        "(?<!cu)bot|crawl|spider|headless|lighthouse|inspectiontool|googleother|facebookexternalhit|meta-external",
        Pattern.CASE_INSENSITIVE);

    private PageReport() {
    }

    public static boolean comesFromSomeonesBrowser(HttpServletRequest request) {
        String userAgent = request.getHeader(HttpHeaders.USER_AGENT);
        String fetchSite = request.getHeader("Sec-Fetch-Site");
        boolean fromOwnPage = fetchSite == null || fetchSite.equals("same-origin");
        return fromOwnPage && userAgent != null && !userAgent.isBlank() && !AUTOMATED_BROWSER.matcher(userAgent).find();
    }
}
